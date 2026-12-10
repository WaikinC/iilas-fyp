"""Run the existing loopback parcel demo with a bounded MSI memory profile."""

import argparse
import asyncio
import base64
from contextvars import ContextVar
from hashlib import sha256
import json
import math
import re
import time
from dataclasses import replace
import os
from pathlib import Path
import sys

import parcel_runtime as parcel
import parcel_warm_protocol as protocol

PROFILE_ID = 'parcel_msi_laptop_v6'
ADMISSION_MIB = 2304
RSS_LIMIT_MIB = 1280
AUDIT_ADMISSION_MIB = 1280
AUDIT_RSS_LIMIT_MIB = 256
MIB = 1024**2


def _limits(mode):
    # The startup audit hashes and checks artifacts without loading TensorFlow.
    if mode == 'audit':
        return replace(parcel.parcel_limits(), min_available_bytes=AUDIT_ADMISSION_MIB*MIB,
                       max_rss_bytes=AUDIT_RSS_LIMIT_MIB*MIB)
    return replace(protocol.native_limits(), min_available_bytes=ADMISSION_MIB*MIB,
                   max_rss_bytes=RSS_LIMIT_MIB*MIB)


def _manager_command(mode, executor):
    script = Path(__file__).resolve()
    bundle_path, bundle_sha256 = executor.bundle_path, executor.bundle_sha256

    def command(directory):
        return [sys.executable, str(script), '_manage', mode, str(directory),
                '--bundle', str(bundle_path), '--bundle-sha256', bundle_sha256]

    return command



# These exact local files are reviewed together before launcher installation.
PREVIEW_AUTH = ('research/parcel_preview_auth.py', '8b2a2dd8044abeb72537bc77332896d263abb01cc4386aa35ccdf5cc96f71a5a')
PREVIEW_ADAPTER = ('outputs/parcel-detector-qualify-20261109/stream_detector.py',
                   'cd5633040ea6e04311fecccd192953843c6bb47af679b1aea1ed765254cbea6b')
PREVIEW_MODEL = ('outputs/parcel-detector-qualify-20261109/warehouse-v1.onnx',
                 'f695550212d2dd2059928f543f3550690527bc0ed7071dca040e5f12c849e432')
PREVIEW_ORIGINS = ('http://127.0.0.1:5173', 'http://localhost:5173')
PREVIEW_MAX_BODY = 1_410_000
PREVIEW_MAX_IMAGE = 1024 * 1024
PREVIEW_MAX_EDGE = 960
REGISTERED_MAX_EDGE = 2048
REGISTERED_MAX_PIXELS = 4_000_000
PREVIEW_MAX_DETECTOR_SECONDS = 4
PREVIEW_SESSION_ID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}')
PREVIEW_BEARER = re.compile(r'Bearer [A-Za-z0-9_.-]{1,8192}')


def _pinned_input(spec, limit):
    from hashlib import sha256

    name, expected = spec
    if not re.fullmatch(r'[a-f0-9]{64}', expected):
        raise ValueError('Preview artifact pin unavailable.')
    root = Path(parcel.__file__).resolve().parents[1]
    path = root / name
    if path.resolve(strict=True) != path or not path.is_file():
        raise ValueError('Preview artifact unavailable.')
    with path.open('rb') as source:
        data = source.read(limit + 1)
    if not 0 < len(data) <= limit or sha256(data).hexdigest() != expected:
        raise ValueError('Preview artifact pin mismatch.')
    return path, data


def _load_pinned_module(name, path, source):
    # Compile the verified source bytes directly, rather than loading an unbound
    # bytecode cache or allowing a second source-file read.
    from types import ModuleType

    module = ModuleType(name)
    module.__file__ = str(path)
    sys.modules[name] = module
    try:
        exec(compile(source, str(path), 'exec'), module.__dict__)
    except Exception:
        sys.modules.pop(name, None)
        raise
    return module


def _preview_dependencies():
    auth_path, auth_source = _pinned_input(PREVIEW_AUTH, 128 * 1024)
    detector_path, detector_source = _pinned_input(PREVIEW_ADAPTER, 128 * 1024)
    _, model = _pinned_input(PREVIEW_MODEL, 32 * MIB)
    auth = _load_pinned_module('_iilas_parcel_preview_auth', auth_path, auth_source)

    def load_detector():
        nonlocal model
        detector = _load_pinned_module('_iilas_parcel_preview_detector', detector_path, detector_source)
        loaded = detector.Detector(model)
        model = None
        return loaded.detect

    if not callable(auth.authorize_preview):
        raise ValueError('Preview authorization unavailable.')
    return load_detector, auth.authorize_preview


def _unique_fields(pairs):
    result = {}
    for name, value in pairs:
        if name in result:
            raise ValueError('Repeated preview field.')
        result[name] = value
    return result


def _parse_preview(body):
    request = json.loads(body.decode('utf-8'), object_pairs_hook=_unique_fields)
    if type(request) is not dict or set(request) != {'sessionId', 'imageBase64'}:
        raise ValueError('Unexpected preview fields.')
    session_id = request['sessionId']
    encoded = request['imageBase64']
    if (not isinstance(session_id, str) or not PREVIEW_SESSION_ID.fullmatch(session_id)
            or not isinstance(encoded, str) or not encoded):
        raise ValueError('Malformed preview request.')
    if len(encoded) > 4 * ((PREVIEW_MAX_IMAGE + 2) // 3):
        raise OverflowError('Preview image exceeds the size limit.')
    raw = base64.b64decode(encoded, validate=True)
    if len(raw) > PREVIEW_MAX_IMAGE:
        raise OverflowError('Preview image exceeds the size limit.')
    if not raw or base64.b64encode(raw).decode('ascii') != encoded:
        raise ValueError('Noncanonical preview image.')
    return session_id, encoded, raw


def _require_bounded_jpeg(raw, *, max_edge, max_pixels):
    # Bound decoded allocation before passing evidence bytes to OpenCV. Keep
    # rejecting malformed codestreams and appended bytes in both paths.
    from tampar_qualification import QualificationError, inspect_jpeg

    try:
        jpeg = inspect_jpeg(raw)
    except (QualificationError, IndexError, ValueError) as error:
        raise ValueError('Malformed preview JPEG.') from error
    width, height = jpeg['width'], jpeg['height']
    if (min(width, height) < 64 or max(width, height) > max_edge
            or width * height > max_pixels or jpeg['jpeg_codestream_end'] != len(raw)):
        raise ValueError('Invalid JPEG dimensions or trailer.')


def _require_preview_jpeg(raw):
    _require_bounded_jpeg(raw, max_edge=PREVIEW_MAX_EDGE, max_pixels=PREVIEW_MAX_EDGE**2)


def _preview_box(result):
    if type(result) is not dict or set(result) != {'box', 'confidence'}:
        raise ValueError('Invalid detector result.')
    box = result['box']
    if type(box) is not dict or set(box) != {'left', 'top', 'width', 'height'}:
        raise ValueError('Invalid detector box.')
    for value in (*box.values(), result['confidence']):
        if type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1:
            raise ValueError('Invalid detector value.')
    if (box['width'] <= 0 or box['height'] <= 0 or box['left'] + box['width'] > 1 + 1e-9
            or box['top'] + box['height'] > 1 + 1e-9):
        raise ValueError('Detector box outside the preview.')
    return box, result['confidence']


def _mount_preview(application, *, load_detector, authorize, predict, condition_busy=lambda: False):
    from fastapi import FastAPI, HTTPException, Request
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.responses import JSONResponse, Response
    from starlette.requests import ClientDisconnect

    preview = FastAPI(openapi_url=None, docs_url=None, redoc_url=None)
    preview.state.parcel_executor = application.state.parcel_executor
    preview.add_middleware(CORSMiddleware, allow_origins=list(PREVIEW_ORIGINS),
                           allow_methods=['POST'], allow_headers=['Authorization', 'Content-Type'],
                           max_age=600)
    active = False
    detector_task = None
    detector = None

    def detect(raw):
        nonlocal detector
        if detector is None:
            detector = load_detector()
        return detector(raw)

    def consume_exception(task):
        if not task.cancelled():
            task.exception()

    @preview.post('/live-parcel')
    async def live_preview(request: Request):
        nonlocal active, detector_task
        if request.headers.getlist('origin') not in [[origin] for origin in PREVIEW_ORIGINS]:
            raise HTTPException(403, 'Preview requires the local IILAS app.')
        authorization = request.headers.getlist('authorization')
        if len(authorization) != 1 or not PREVIEW_BEARER.fullmatch(authorization[0]):
            raise HTTPException(401, 'Preview requires a local sign-in.')
        content_type = request.headers.getlist('content-type')
        if len(content_type) != 1 or content_type[0].split(';', 1)[0].strip().lower() != 'application/json':
            raise HTTPException(415, 'Preview requires JSON.')
        lengths = request.headers.getlist('content-length')
        if lengths:
            if len(lengths) != 1 or not re.fullmatch(r'[0-9]{1,12}', lengths[0]):
                raise HTTPException(422, 'Invalid preview request.')
            if int(lengths[0]) > PREVIEW_MAX_BODY:
                raise HTTPException(413, 'Preview request exceeds the size limit.')

        # Repeated frames and other clients never queue behind inference.
        # The detector thread remains accounted for if its HTTP waiter times out.
        if active or condition_busy() or (detector_task is not None and not detector_task.done()):
            raise HTTPException(429, 'Parcel preview is busy.')
        active = True
        try:
            body = bytearray()
            try:
                async with asyncio.timeout(4):
                    async for chunk in request.stream():
                        if len(body) + len(chunk) > PREVIEW_MAX_BODY:
                            raise HTTPException(413, 'Preview request exceeds the size limit.')
                        body.extend(chunk)
            except TimeoutError:
                raise HTTPException(408, 'Preview upload expired.') from None
            except ClientDisconnect:
                return Response(status_code=499)
            try:
                session_id, encoded, raw = _parse_preview(body)
            except OverflowError:
                raise HTTPException(413, 'Preview image exceeds the size limit.') from None
            except (ValueError, RecursionError):
                raise HTTPException(422, 'Invalid preview request.') from None
            finally:
                body.clear()
            try:
                async with asyncio.timeout(4):
                    allowed = await authorize(authorization[0], session_id)
            except Exception:
                raise HTTPException(503, 'Preview access could not be checked.') from None
            if allowed is not True:
                raise HTTPException(403, 'Start an authorized local parcel session.')
            try:
                _require_preview_jpeg(raw)
            except ValueError:
                raise HTTPException(422, 'Invalid preview JPEG.') from None

            from hashlib import sha256
            digest = sha256(raw).hexdigest()
            detector_task = asyncio.create_task(asyncio.to_thread(detect, raw))
            detector_task.add_done_callback(consume_exception)
            try:
                detected = await asyncio.wait_for(asyncio.shield(detector_task), PREVIEW_MAX_DETECTOR_SECONDS)
                if detected is None:
                    return JSONResponse({'status': 'NoParcel', 'imageSha256': digest},
                                        headers={'Cache-Control': 'no-store'})
                box, detection_confidence = _preview_box(detected)
            except TimeoutError:
                raise HTTPException(504, 'Parcel detection took too long.') from None
            except Exception:
                raise HTTPException(503, 'Parcel detector is unavailable.') from None

            label = confidence = None
            # Classify the very same JPEG. The trusted evidence route independently
            # validates and analyzes the original bytes if the user session saves it.
            try:
                result = await predict(request, encoded)
                if isinstance(result, Response):
                    return result
                if result['status'] == 'predicted' and result['evidenceSha256'] == digest:
                    label, confidence = result['label'], result['confidence']
            except HTTPException as error:
                if error.status_code not in (429, 503, 504):
                    raise

            return JSONResponse({'status': 'Detected', 'imageSha256': digest, 'box': box,
                                 'detectionConfidence': detection_confidence,
                                 'condition': label, 'confidence': confidence},
                                headers={'Cache-Control': 'no-store'})
        finally:
            active = False

    application.mount('/preview', preview)



PREVIEW_LITE_MODEL = ('research/datasets/parcel-preview-lite-20261109-fp32a/parcel-preview-float32.tflite',
                      '9bdb161feea4a5744f684fb9bb64f0cd6d716b02a6904b937ef11f72d21b4562')
PREVIEW_LITE_MODEL_BYTES = 8_897_892
REGISTERED_LITE_PARITY = ('research/datasets/parcel-preview-lite-20261109-fp32a/preview-parity.json',
                          '2076094dd41542dc3d4b76f67f44f1d44066bc2668ad7c8890abd4b7e876bb6f')
REGISTERED_LITE_MAX_PARITY_ERROR = 1e-4
PREVIEW_LITE_RUNTIME = 'outputs/parcel-preview-lite-20261109/runtime-verified'
PREVIEW_LITE_RUNTIME_MANIFEST = ('outputs/parcel-preview-lite-20261109/runtime-files.json',
                                 '0544b5ac0447eeb43ed4b8456d50cee011afa162d4442e10632e101738e0988d')
PREVIEW_INPUTS = ('research/parcel_inputs.py',
                  'ef4b1f5d2fd0e297a2670b154c6d7ee98d38dd7389e7f001088a0498bc56410e')


def _verify_lite_runtime():
    from hashlib import sha256

    _, payload = _pinned_input(PREVIEW_LITE_RUNTIME_MANIFEST, 128 * 1024)
    manifest = json.loads(payload, object_pairs_hook=_unique_fields)
    if type(manifest) is not dict or set(manifest) != {'files'}:
        raise ValueError('Invalid LiteRT file manifest.')
    expected = manifest['files']
    if type(expected) is not dict or not 1 <= len(expected) <= 200:
        raise ValueError('Invalid LiteRT file inventory.')
    root = Path(parcel.__file__).resolve().parents[1] / PREVIEW_LITE_RUNTIME
    if not root.is_dir() or root.resolve(strict=True) != root:
        raise ValueError('Invalid LiteRT runtime path.')

    found = set()
    total = 0
    for index, path in enumerate(root.rglob('*'), 1):
        if index > 400 or path.is_symlink() or path.resolve(strict=True) != path:
            raise ValueError('Invalid LiteRT file path.')
        if path.is_dir():
            continue
        name = path.relative_to(root).as_posix()
        record = expected.get(name)
        if (not path.is_file() or type(record) is not dict or set(record) != {'bytes', 'sha256'}
                or type(record['bytes']) is not int or not 0 <= record['bytes'] <= 64 * MIB
                or not isinstance(record['sha256'], str)
                or not re.fullmatch(r'[a-f0-9]{64}', record['sha256'])):
            raise ValueError('Invalid LiteRT file entry.')
        total += record['bytes']
        if total > 128 * MIB or path.stat().st_size != record['bytes']:
            raise ValueError('LiteRT runtime exceeds the verified size.')
        digest = sha256()
        count = 0
        with path.open('rb') as file:
            while chunk := file.read(MIB):
                count += len(chunk)
                if count > record['bytes']:
                    raise ValueError('LiteRT runtime changed during verification.')
                digest.update(chunk)
        if count != record['bytes'] or digest.hexdigest() != record['sha256']:
            raise ValueError('LiteRT file pin mismatch.')
        found.add(name)
    if found != set(expected):
        raise ValueError('LiteRT runtime inventory mismatch.')
    return root


def _load_lite_condition(model, preparation):
    from importlib import import_module
    import numpy as np

    # The pinned inventory includes any bundled bytecode. Do not alter it.
    root = _verify_lite_runtime()
    if any(name == 'ai_edge_litert' or name.startswith('ai_edge_litert.') for name in sys.modules):
        raise ValueError('Unexpected LiteRT import before verification.')
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(root))
    try:
        runtime = import_module('ai_edge_litert.interpreter')
    finally:
        sys.path.remove(str(root))
    if not Path(runtime.__file__).resolve(strict=True).is_relative_to(root):
        raise ValueError('LiteRT was not loaded from the verified directory.')
    interpreter = runtime.Interpreter(model_content=model, num_threads=1)
    interpreter.allocate_tensors()
    inputs, outputs = interpreter.get_input_details(), interpreter.get_output_details()
    if len(inputs) != 1 or len(outputs) != 1:
        raise ValueError('Unexpected LiteRT tensor count.')
    for record, shape in ((inputs[0], (1, 224, 224, 3)), (outputs[0], (1, 2))):
        if (tuple(record['shape']) != shape or tuple(record['shape_signature']) != shape
                or record['dtype'] != np.float32):
            raise ValueError('Unexpected LiteRT tensor contract.')

    def classify(raw, *, registered=False):
        rgb = preparation.decode_rgb(raw)
        height, width = rgb.shape[:2]
        edge = REGISTERED_MAX_EDGE if registered else PREVIEW_MAX_EDGE
        pixels = REGISTERED_MAX_PIXELS if registered else PREVIEW_MAX_EDGE**2
        if min(width, height) < 64 or max(width, height) > edge or width * height > pixels:
            raise ValueError('Invalid decoded parcel dimensions.')
        tensor = preparation.prepare_image(rgb, 'clahe')[None, ...]
        if tensor.shape != (1, 224, 224, 3) or tensor.dtype != np.float32:
            raise ValueError('Invalid preview preprocessing result.')
        interpreter.set_tensor(inputs[0]['index'], tensor)
        interpreter.invoke()
        scores = interpreter.get_tensor(outputs[0]['index'])
        if scores.shape != (1, 2) or scores.dtype != np.float32 or not np.isfinite(scores).all():
            raise ValueError('Invalid preview condition scores.')
        normal, damaged = scores[0].tolist()
        if (not 0 <= normal <= 1 or not 0 <= damaged <= 1
                or abs(normal + damaged - 1) > 1e-5):
            raise ValueError('Invalid preview condition scores.')
        label = None if normal == damaged else ('Normal' if normal > damaged else 'Damaged')
        return {'status': 'abstained' if label is None else 'predicted',
                'label': label, 'confidence': max(normal, damaged),
                'probabilities': [normal, damaged],
                'evidenceSha256': sha256(raw).hexdigest()}

    return classify


def _lite_preview_dependencies():
    """Share one verified float32 interpreter across local JPEG requests."""
    from fastapi import HTTPException

    _, model = _pinned_input(PREVIEW_LITE_MODEL, PREVIEW_LITE_MODEL_BYTES)
    if len(model) != PREVIEW_LITE_MODEL_BYTES:
        raise ValueError('Invalid LiteRT model size.')
    inputs_path, inputs_source = _pinned_input(PREVIEW_INPUTS, 64 * 1024)
    _verify_lite_runtime()
    classify = None
    pending = None
    pending_registered = False

    def classify_image(image, registered):
        nonlocal classify
        if registered:
            from parcel_gpu_serving import _check_artifact

            _check_artifact()
        if classify is None:
            sys.dont_write_bytecode = True
            preparation = _load_pinned_module('_iilas_preview_lite_inputs', inputs_path, inputs_source)
            classify = _load_lite_condition(model, preparation)
        result = classify(base64.b64decode(image, validate=True), registered=registered)
        if registered:
            _check_artifact()
        return result

    def busy(*, registered_only=False):
        return (pending is not None and not pending.done()
                and (not registered_only or pending_registered))

    def consume_exception(task):
        if not task.cancelled():
            task.exception()

    async def predict(_request, image, *, registered=False):
        nonlocal pending, pending_registered
        if busy():
            raise HTTPException(429, 'Preview condition analysis is busy.')
        pending_registered = registered
        pending = asyncio.create_task(asyncio.to_thread(classify_image, image, registered))
        pending.add_done_callback(consume_exception)
        try:
            return await asyncio.wait_for(asyncio.shield(pending), 4)
        except TimeoutError:
            raise HTTPException(504, 'Preview condition analysis took too long.') from None
        except Exception:
            raise HTTPException(503, 'Preview condition analysis is unavailable.') from None

    return predict, busy


def _registered_lite_source():
    _, payload = _pinned_input(REGISTERED_LITE_PARITY, 64 * 1024)
    report = json.loads(payload, object_pairs_hook=_unique_fields)
    if (type(report) is not dict or report.get('sha256') != PREVIEW_LITE_MODEL[1]
            or report.get('bytes') != PREVIEW_LITE_MODEL_BYTES
            or not parcel.HASH.fullmatch(report.get('source_sha256', ''))
            or report.get('dtype') != 'float32' or report.get('batch') != 1
            or report.get('input_shape') != [1, 224, 224, 3] or report.get('output_shape') != [1, 2]
            or report.get('class_order') != ['Normal', 'Damaged']
            or report.get('preprocessing') != 'rgb-letterbox224-v1' or report.get('contrast') != 'clahe'
            or report.get('decision_flips') != 0
            or not 0 <= report.get('max_abs_error', math.inf) <= REGISTERED_LITE_MAX_PARITY_ERROR
            or any(report.get(flag) is not False for flag in
                   ('training', 'accuracy_claim', 'reserved_test_used', 'operationally_approved'))):
        raise ValueError('Registered-photo conversion does not match the frozen model contract.')
    return report['source_sha256']


def _registered_jpeg(image):
    if not isinstance(image, str) or len(image) > 4 * ((PREVIEW_MAX_IMAGE + 2) // 3):
        return None
    try:
        raw = base64.b64decode(image, validate=True)
        if not raw or len(raw) > PREVIEW_MAX_IMAGE or base64.b64encode(raw).decode('ascii') != image:
            return None
        _require_bounded_jpeg(raw, max_edge=REGISTERED_MAX_EDGE, max_pixels=REGISTERED_MAX_PIXELS)
    except (ValueError, ImportError):
        return None
    return raw


def _registered_lite_result(result, request, began):
    if (type(result) is not dict or result.get('status') != 'predicted'
            or result.get('evidenceSha256') != request['evidenceSha256']):
        return None
    scores = result.get('probabilities')
    # Leave decisions inside twice the observed conversion tolerance to the
    # original model. The original result validator checks the whole record.
    if (type(scores) is not list or len(scores) != 2
            or any(type(score) not in (int, float) for score in scores)
            or abs(scores[0] - scores[1]) <= 2 * REGISTERED_LITE_MAX_PARITY_ERROR):
        return None
    raw = dict(requestId=request['requestId'], status=result['status'], label=result.get('label'),
               confidence=result.get('confidence'), probabilities=scores, confidenceMeaning='uncalibrated',
               model='MobileNetV2', preprocessing='rgb-letterbox224-v1', contrast='clahe',
               evidenceSha256=request['evidenceSha256'], processingTimeMs=(time.monotonic()-began)*1000,
               humanReviewRequired=True, operationally_approved=False, classOrder=['Normal', 'Damaged'],
               acceptanceSha256=None, **request['bindings'])
    return parcel._validate_result(raw, request)


_registered_photo_route = ContextVar('registered_photo_route', default=False)


class _RegisteredPhotoScope:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        token = _registered_photo_route.set(scope.get('type') == 'http' and scope.get('method') == 'POST'
                                            and scope.get('path') == '/predict')
        try:
            await self.app(scope, receive, send)
        finally:
            _registered_photo_route.reset(token)


def _bind_registered_photo(application, executor, predict, condition_busy):
    from fastapi import HTTPException

    try:
        source_sha256 = _registered_lite_source()
    except (OSError, ValueError, TypeError):
        return
    original_run = executor.run

    async def run(request_id, image, artifacts, cancel_event=None):
        # The existing HTTP route authenticates and checks the live manifest
        # before calling this executor, then validates the returned record.
        if condition_busy(registered_only=True):
            raise parcel.ParcelBusy('Registered parcel analysis is busy.')
        if (not _registered_photo_route.get() or executor._cache is not None
                or condition_busy() or _registered_jpeg(image) is None):
            return await original_run(request_id, image, artifacts, cancel_event)

        began = time.monotonic()
        request = protocol.frame_request(request_id, image, artifacts)
        if request['bindings']['modelVersion'] != source_sha256:
            return await original_run(request_id, image, artifacts, cancel_event)

        executor._admit(cancel_event)
        try:
            outcome = None
            try:
                response = await predict(None, image, registered=True)
                outcome = _registered_lite_result(response, request, began)
            except HTTPException as error:
                # A timed-out thread remains accounted for by condition_busy.
                # Waiters cannot launch a second model while it is still running.
                if condition_busy(registered_only=True):
                    raise parcel.ParcelTimeout('Registered parcel analysis exceeded its deadline.') from None
                if error.status_code not in (429, 503, 504):
                    raise
            except parcel.ParcelUnavailable:
                pass
            executor._deadline(began, cancel_event)
            if outcome is not None:
                return outcome
        finally:
            executor._busy = False
            executor._active_done.set()
        return await original_run(request_id, image, artifacts, cancel_event)

    application.add_middleware(_RegisteredPhotoScope)
    executor.run = run




def create_app():
    # Child managers do not import the HTTP framework.
    import serve_parcel_local_eval as original
    from parcel_warm_runtime import WarmParcelExecutor

    application = original.create_app()
    executor = application.state.parcel_executor
    if (type(executor) is not WarmParcelExecutor or executor.busy
            or executor._cache is not None or executor._closed
            or type(executor._cold) is not parcel.ParcelExecutor
            or executor._cold.busy):
        raise ValueError('Fresh local parcel configuration required.')

    # The original lifespan and routes close over this exact executor. Bind its
    # native commands before startup so audit, inference and drain use it.
    executor._manager_command = _manager_command('warm', executor)
    executor._cold = parcel.ParcelExecutor(manager_command=_manager_command('audit', executor))
    application.state.parcel_snapshot['resourceProfile'] = PROFILE_ID
    load_detector, authorize = _preview_dependencies()
    predict, condition_busy = _lite_preview_dependencies()
    _mount_preview(application, load_detector=load_detector, authorize=authorize,
                   predict=predict, condition_busy=condition_busy)
    _bind_registered_photo(application, executor, predict, condition_busy)
    return application


def _manage(mode, directory, bundle_path, bundle_sha256):
    bundle = protocol.load_bundle(bundle_path, bundle_sha256)
    directory = parcel._directory(directory)
    limits = _limits(mode)
    if mode == 'audit':
        request = parcel._json(directory/'input.json', 8192)
        if request['mode'] != 'audit' or parcel._request_artifacts(request) != bundle.artifacts:
            raise parcel.ParcelUnavailable('Local parcel audit is unavailable.')
        parcel.manage(directory, limits=limits)
        return

    worker = Path(protocol.__file__).with_name('parcel_warm_worker.py')
    parcel.manage(directory, limits=limits, worker_command=lambda path: [
        sys.executable, str(worker), '_worker', str(path),
        '--bundle', str(bundle.path), '--bundle-sha256', bundle.sha256,
    ])


def main():
    parser = argparse.ArgumentParser(description='Bounded local MSI parcel service')
    commands = parser.add_subparsers(dest='command', required=True)
    serve = commands.add_parser('serve')
    serve.add_argument('--port', type=int, required=True)
    manager = commands.add_parser('_manage')
    manager.add_argument('mode', choices=('audit', 'warm'))
    manager.add_argument('directory', type=Path)
    manager.add_argument('--bundle', type=Path, required=True)
    manager.add_argument('--bundle-sha256', required=True)
    args = parser.parse_args()
    if args.command == '_manage':
        try:
            _manage(args.mode, args.directory, args.bundle, args.bundle_sha256)
        except Exception:
            return 2
        return 0

    if not 1 <= args.port <= 65535:
        parser.error('Port must be between 1 and 65535.')
    if not os.environ.get('IILAS_RESEARCH_TOKEN', '').strip():
        parser.error('Existing service authentication environment is required.')
    try:
        application = create_app()
    except ValueError:
        parser.error('Complete server-owned local evaluation configuration required.')
    import uvicorn
    uvicorn.run(application, host='127.0.0.1', port=args.port, proxy_headers=False)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
