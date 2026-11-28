# Permanent project rules

1. The requirements are in `docs/MDM_Spec.md`. Always read it before building anything. Match it exactly: every FR-xxx, UI-xxx, Appendix C screen, Appendix D flow and AT-xxx acceptance scenario.
2. Stack: React + TypeScript + Vite + Tailwind CSS v4 + react-router-dom + lucide-react. No backend yet; use typed mock data in `src/data`.
3. Colors: use only the tokens in `src/index.css` (brand, brand-dark, brand-tint, page, line, ink, mute) plus green, yellow and red for status badges. Never change or add brand colors.
4. The UI must be simple: 6 menu items only (Dashboard, Devices, Approvals, Policies, Audit & reports, Settings). Put the rest inside tabs. One main button per page. Plain words in labels. Sentence case.
5. Approval status and compliance status are always separate badges.
6. Show each device signal with its source and freshness. Never merge the 8 "last used" signals into one value.
7. Mask serial, IMEI and MAC by default. Reveal needs a permission check and writes an audit event.
8. Show the active tenant and workspace everywhere. Never switch scope silently.
9. Every admin action requires a reason and writes an audit event.
10. Add empty, loading and error states. Keyboard accessible. Responsive.
