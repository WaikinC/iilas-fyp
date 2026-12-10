# IILAS model catalog

On MSI, open `research/models/README.md` in the primary application checkout for the local library. Its per-model folders hold copies of selected weights with their exact source paths and SHA-256 checks. The library is Git-ignored. Serving and research tools resolve the original paths in their approved manifests and experiment receipts.

| Family | Artifact or study | Role and original location |
| --- | --- | --- |
| Stock risk | RF14, 14 inputs | Frozen demo artifact at `research/datasets/inventory-simulation-v2/development-01/final-RF14.joblib`. Context evaluation and provenance are in the [research guide](../README.md). |
| Stock risk | Schedule RF19 and paired RF14 | Research candidate and comparison for the 6 November holdout. The selected weights are `final-schedule.joblib` and `final-rf14.joblib` under `research/datasets/inventory-schedule-v3-development-20261106` in the research development checkout. See research/INVENTORY_SCHEDULE_PROTOCOL_2026-11-06.md in the research development checkout. |
| Delivery risk | Synthetic RF, candidate 02 | Frozen demo artifact at `research/datasets/delivery-simulation-v1/development-01/candidate-02/job.joblib`. The Python entry point is `research/serve_delivery_demo_local_eval.py`. |
| Delivery risk | Delivery timing trial | Research evidence from a single comparison with two additional timing features. See `research/datasets/delivery-timing-trial-20261106` in the research development checkout. This trial saved metrics rather than a weight file. |
| Delivery risk | Olist V1 baseline and V2 expanded RF | Separate retrospective lateness benchmarks. The library indexes the verified `primary-00-RF` and `v2-01-RF` selections, their original weights and saved evidence. [Olist protocol](../OLIST_CONDITIONAL_EXPERIMENT_2026-10-20.md). |
| Parcel damage | MobileNetV2 CLAHE and EfficientNetB0 | Saved image model and comparator under `research/datasets/parcel-visible-gpu-20261021/develop-02`, each with its own `classifier.keras`. The image study and live-camera qualification are separate. [Research guide](../README.md). |

Use the model role and version when citing results. Keep model weights, data, private receipts and serving credentials in their ignored locations. Preserve the original filenames, hashes and approvals when updating the local library.
