# Start here - IILAS AI research

Open [the organised folders](_START_HERE/) in Windows Explorer for six labelled folders. Its shortcuts lead to the existing local files. Python, Markdown and JSON shortcuts open in Notepad for inspection. Folder shortcuts open the original folder.

| Folder | What you will find |
| --- | --- |
| 01 Models | The three demo model locations and the existing eight-weight model library |
| 02 Training scripts | Python code that learns model weights |
| 03 Datasets | Data templates, simulated cohorts, public sources and experiment directories |
| 04 Accuracy results | A short accuracy guide, readable reports and saved evaluation JSON |
| 05 Application serving | Python services that connect saved models to IILAS |
| 06 Other research and protocols | Supporting code, software tests, historical notes and protocols |

## How the pieces connect

Dataset -> training script -> saved model -> evaluation report -> approved serving service -> IILAS.

A `.joblib` or `.keras` file is a saved model. A `.py` file is code. CSV, JSON tables and images can be data. `evaluation.json` and dated experiment reports contain accuracy evidence. Runtime manifests connect exact model/source paths and hashes to the application.

The research directory contains both training experiments and application inference modules. Changing an original file's location can affect the application. The current demo checks exact source/model paths and SHA-256 values, and Python modules also depend on their relative locations. These organised folders provide local navigation to the original files.

Stock RF14 scored 81.53% on simulated labels. Delivery RF scored 98.33% on synthetic triage labels. Parcel MobileNetV2 scored 90.67% on 75 admitted publisher-source images. Read `04 Accuracy results/README.md` for their distinct populations and limitations.

The existing study reports retain their original dates and measured results. Model candidates in the library have separate roles and evaluation records. Completed holdout evaluations retain their original claims and output directories.

## Direct guides

- [01 Models](_START_HERE/01%20Models/README.md)
- [02 Training scripts](_START_HERE/02%20Training%20scripts/README.md)
- [03 Datasets](_START_HERE/03%20Datasets/README.md)
- [04 Accuracy results](_START_HERE/04%20Accuracy%20results/README.md)
- [05 Application serving](_START_HERE/05%20Application%20serving/README.md)
- [06 Other research and protocols](_START_HERE/06%20Other%20research%20and%20protocols/README.md)
