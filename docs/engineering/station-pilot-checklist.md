# Station pilot acceptance

Review date 2026-12-26. Keep public ordering closed. Record the commit, environment, test evidence and reviewer for each gate. Simulator CI alone cannot qualify hardware.

## Sandbox regression

- [ ] Run simulated-queue.e2e.test.ts against PostgreSQL on the integrated release branch. Check duplicate payment events, station outages, restart during printing and concurrent workers.
- [ ] Confirm one reservation per occupied slot. Test full capacity, pickup across two API instances, invalid and expired confirmations, cleanup, and support holds after 48 hours.
- [ ] Verify Swedish and English customer journeys in a browser, including interrupted scans, offline stations and recovery. Keep station credentials off customer devices.
- [ ] Verify reminders at 24 and 44 hours, suppression after collection, refund reconciliation, document deletion and log privacy with synthetic data.
- [ ] Exercise rollback with orders in flight. Disable SIMULATED_QUEUE and restart all simulator instances together. Reconcile outstanding reservations before resuming.

## Physical station and release

- [ ] Submit two distinguishable test documents concurrently. Verify page counts, separation, sealed packing and correct locker routing with no exposed customer pages.
- [ ] Interrupt power and network during print, transfer and door opening. Reconcile job IDs and sensor evidence before any retry. Ambiguous physical outcomes require staff review.
- [ ] Test jam, paper depletion, full locker bank, stuck door, duplicate sensor events and wrong-station scans. Never mark collected on an open command alone.
- [ ] Verify staff clearance of overdue parcels and documented disposal before reuse. Check printer spool deletion, device credential rotation and remote disablement.
- [ ] Demonstrate staging restore, monitoring, incident response and rollback. Obtain explicit owner approvals before hardware integration, production deployment and public ordering.
