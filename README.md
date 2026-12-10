# IILAS

The **Integrated Inventory and Logistics Administration System** is a two-person final-year project. It connects inventory, warehouse preparation, and logistics so staff can follow a shipment from order request through proof of delivery.

## What the application does

| Workflow | Implemented features |
| --- | --- |
| Inventory | Create and archive products with generated SKUs and barcodes. Record stock receipts, reservations, releases, issues, and transfers. Track purchase orders through approval and partial or full receipt. |
| Warehouse and dispatch | Accept a customer order against inventory, allocate and pick stock, confirm packing, and hand the prepared shipment to logistics. Schedule a driver and vehicle before dispatch. |
| Delivery | Record delivery progress, exceptions, returns, and proof of delivery. Share shipment progress, the latest shared driver location, and delivery proof with the customer. |
| Reporting and verification | Review stock movement trends, purchase order status, shipment status, delivery outcomes, and delivery event activity. Open source records, export report data, and verify eligible stock movements and delivery proof using SHA-256 hashes. |
| User Management | Approve accounts and assign role-based access for staff, drivers, and customers. |

## Project contributions

- **Choong Wai Kin** developed the logistics scope, covering order and dispatch, transport planning, fleet management, delivery monitoring, and logistics reporting and evidence verification.
- **Wong Ric Hang** developed the inventory scope, covering product and stock management, warehouse operations, procurement, and inventory reporting and verification.

The two areas share user management and reporting. The prepared-shipment handover connects warehouse and logistics work.

## Technology

- **Web** uses React, TypeScript, and Vite.
- **Backend and data** use Node.js, Firebase Authentication, and Cloud Firestore.
- **AI experiments** use Python and scikit-learn Random Forest models for stock and delivery risk. MobileNetV2 supports experimental parcel photo analysis.
- **Blockchain verification** uses a Solidity contract on a Hardhat demo chain. MetaMask signs hash registration. A match tells the reviewer that the checked content agrees with the registered fingerprint.
- **Driver app** includes a Capacitor and Kotlin Android build with a local queue for delivery updates.

The risk models were evaluated on simulated scenarios. Parcel analysis is experimental. Staff review the results and decide what operational action to take.

## Build locally

Use Node.js 22.13 or later within major version 22.

```sh
npm ci
npm run build
npm run dev
```

Configure your own Firebase settings using `firebase-config.example.json` before signing in. The AI and blockchain demos also require their configured local services and model artifacts. See [Source backup and setup](SOURCE_BACKUP.md) for the project layout and runtime requirements.
