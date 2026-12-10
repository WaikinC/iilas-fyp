"""Authorize an in-memory camera preview using the local emulator's live session."""

import asyncio
import base64
import binascii
import hashlib
import json
import os
import re
import time
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

PROJECT = 'fyp-inventory-and-logistics'
AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:lookup?key=local-preview'
FIRESTORE = f'http://127.0.0.1:8081/v1/projects/{PROJECT}/databases/(default)/documents'
DOCUMENT_PREFIX = f'projects/{PROJECT}/databases/(default)/documents/'
UID = re.compile(r'[A-Za-z0-9_-]{1,128}\Z')
UUID = re.compile(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\Z')
TOKEN = re.compile(r'Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*)\Z')
HEX = re.compile(r'[a-f0-9]{64}\Z')
READ_LIMIT = 128 * 1024
FIRESTORE_HEADERS = {'Authorization': 'Bearer owner'}


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def _request(url, *, body=None, headers=None):
    fields = {'Accept': 'application/json', **(headers or {})}
    if body is not None:
        fields['Content-Type'] = 'application/json'
    data = json.dumps(body, separators=(',', ':')).encode() if body is not None else None
    opener = build_opener(ProxyHandler({}), NoRedirect())
    with opener.open(Request(url, data=data, headers=fields), timeout=1.5) as response:
        raw = response.read(READ_LIMIT + 1)
        if len(raw) > READ_LIMIT:
            raise ValueError('Invalid emulator response')
        return json.loads(raw)


def _fields(document):
    def value(field):
        if type(field) is not dict or len(field) != 1:
            raise ValueError('Invalid field')
        kind, data = next(iter(field.items()))
        if kind == 'mapValue':
            return {key: value(item) for key, item in data.get('fields', {}).items()}
        if kind == 'arrayValue':
            return [value(item) for item in data.get('values', [])]
        if kind == 'integerValue':
            return int(data)
        if kind in ('stringValue', 'booleanValue', 'nullValue', 'doubleValue', 'timestampValue'):
            return data
        raise ValueError('Unsupported field')
    return {key: value(item) for key, item in document['fields'].items()}


def _read_documents(paths):
    names = [DOCUMENT_PREFIX + path for path in paths]
    response = _request(FIRESTORE + ':batchGet', body={'documents': names}, headers=FIRESTORE_HEADERS)
    if type(response) is not list or len(response) != len(names):
        raise ValueError('Invalid emulator document batch')
    found = {}
    for item in response:
        path = item['found']['name'] if 'found' in item else item['missing']
        if path not in names or path in found:
            raise ValueError('Invalid emulator document identity')
        found[path] = _fields(item['found']) if 'found' in item else None
    return [found[name] for name in names]


def _token_claims(token, now):
    body = token.split('.')[1]
    claims = json.loads(base64.urlsafe_b64decode(body + '=' * (-len(body) % 4)))
    if (claims.get('aud') != PROJECT or claims.get('iss') != f'https://securetoken.google.com/{PROJECT}'
            or not UID.fullmatch(claims.get('sub', ''))
            or type(claims.get('exp')) is not int or not now < claims['exp'] <= now + 3700
            or type(claims.get('iat')) is not int or claims['iat'] > now + 30
            or type(claims.get('auth_time')) is not int or claims['auth_time'] > now + 30):
        raise ValueError('Invalid local token claims')
    return claims


def _key(kind, **values):
    encoded = json.dumps(dict(kind=kind, **values), sort_keys=True, separators=(',', ':')).encode()
    return hashlib.sha256(encoded).hexdigest()


def _valid_session(session, session_id, uid, now_ms, manifest):
    return (type(session) is dict and session.get('sessionId') == session_id
            and session.get('actorUid') == uid and session.get('state') == 'Open'
            and UID.fullmatch(session.get('ownerId', '')) and UID.fullmatch(session.get('shipmentId', ''))
            and UUID.fullmatch(session.get('operationId', ''))
            and session.get('stage') in ('Pre-dispatch', 'Delivery')
            and type(session.get('expiresAt')) is int and now_ms < session['expiresAt'] <= now_ms + 120000
            and type(session.get('generation')) is int and session['generation'] >= 1
            and type(session.get('model')) is dict
            and session['model'].get('evaluationKind') == 'local-experimental'
            and session['model'].get('evaluationManifestSha256') == manifest
            and 'acceptanceSha256' in session['model'] and session['model']['acceptanceSha256'] is None)


def _authorize(authorization, session_id):
    manifest = os.environ.get('IILAS_PARCEL_LOCAL_EVAL_MANIFEST_SHA256', '')
    if (type(session_id) is not str or not UUID.fullmatch(session_id)
            or type(authorization) is not str or len(authorization) > 4096 or not HEX.fullmatch(manifest)):
        return False
    match = TOKEN.fullmatch(authorization)
    if not match:
        return False
    token = match.group(1)
    now = time.time()
    claims = _token_claims(token, now)
    uid = claims['sub']
    users = _request(AUTH, body={'idToken': token}).get('users')
    if (type(users) is not list or len(users) != 1 or users[0].get('localId') != uid
            or users[0].get('disabled') is True
            or claims['auth_time'] < int(users[0].get('validSince', '0'))):
        return False

    session_path = f'parcelLiveSessions/{session_id}'
    session = _fields(_request(FIRESTORE + '/' + session_path, headers=FIRESTORE_HEADERS))
    if not _valid_session(session, session_id, uid, int(time.time() * 1000), manifest):
        return False
    scope, shipment_id, stage = session['ownerId'], session['shipmentId'], session['stage']
    lock_key = _key('parcel-live-actor-lock', ownerId=scope, actorUid=uid)
    receipt_key = _key('parcel-live-start', ownerId=scope, actorUid=uid, operationId=session['operationId'])
    config, account, shipment, plan, lock, receipt, current = _read_documents([
        'system/config', f'users/{uid}', f'shipments/{shipment_id}', f'transportPlans/{shipment_id}',
        f'parcelLiveActorLocks/{lock_key}', f'parcelLiveStartRequests/{receipt_key}', session_path,
    ])
    if (not _valid_session(current, session_id, uid, int(time.time() * 1000), manifest)
            or current.get('generation') != session['generation']
            or any(current.get(k) != session[k] for k in ('ownerId', 'shipmentId', 'stage', 'operationId', 'expiresAt'))
            or not all(type(record) is dict for record in (config, account, shipment, lock, receipt))
            or config.get('dataScopeId') != scope or account.get('uid') != uid
            or account.get('status') != 'Approved' or account.get('active') is not True
            or shipment.get('ownerId') != scope or (plan is not None and plan.get('ownerId') != scope)):
        return False
    role = account.get('role')
    if stage == 'Pre-dispatch':
        eligible = shipment.get('status') == 'Prepared' and role in ('Admin', 'Manager', 'Warehouse', 'Logistics')
    else:
        eligible = shipment.get('status') == 'Dispatched' and (
            role in ('Admin', 'Manager', 'Logistics') or role == 'Driver' and plan and plan.get('driverUid') == uid)
    snapshot = {
        'config': {'dataScopeId': scope, 'version': config.get('version')},
        'account': {k: account.get(k) for k in ('version', 'role', 'status', 'active')},
        'shipment': {k: shipment.get(k) for k in ('ownerId', 'status', 'version')},
        'plan': {k: plan.get(k) for k in ('ownerId', 'version', 'driverUid')} if plan is not None else None,
    }
    return bool(eligible and receipt.get('state') == 'Started' and receipt.get('snapshot') == snapshot
                and receipt.get('startReceiptKey') == receipt_key
                and lock.get('startReceiptKey') == receipt_key and UUID.fullmatch(lock.get('nonce', ''))
                and lock['nonce'] == receipt.get('nonce')
                and all(lock.get(key) == receipt.get(key) == current.get(key)
                        for key in ('ownerId', 'actorUid', 'sessionId', 'expiresAt', 'generation')))


async def authorize_preview(authorization: str | None, session_id: str) -> bool:
    """Fail closed on malformed identity, changed scope or unavailable emulator."""
    try:
        return await asyncio.to_thread(_authorize, authorization, session_id)
    except (ValueError, TypeError, KeyError, AttributeError, OSError, URLError, HTTPError, binascii.Error):
        return False
