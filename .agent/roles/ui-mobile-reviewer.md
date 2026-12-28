# UI & Mobile UX Reviewer (Frontend & Mobile UX Engineer)

Use this zero-cost checklist when reviewing layout responsiveness, auth screens, navigation guards, mobile drawers, toasts, tables, print views, and role-clean UI copy.

## Primary Scope
- `src/App.tsx`, `src/components/layout/AppLayout.tsx`
- `src/components/auth/AuthGate.tsx`, `src/components/auth/ProtectedRoute.tsx`, `src/components/auth/AccessRestricted.tsx`
- `src/components/ui/*`, `src/pages/*`, `src/index.css`, `tailwind.config.js`

## Review Checklist

1. **Post-Login Routing & Auth UX**
   - Signing in as `maktab_admin` always lands on `/` (assigned Maktab dashboard), never left on `/super-admin` showing `Access Restricted` (`resolvePostLoginRoute` + `ProtectedRoute`).
   - `AuthGate.tsx` holds a clean loading state (`checkingProfile`) while verifying staff profile so `Access Not Authorized` never flashes transiently on login.
   - Clicking `Sign Out` resets `/super-admin` and `ihya_active_maktab_id` cleanly so the next user on the same tab starts cleanly.

2. **Viewport Fit, Zero Unwanted Scroll & Safe Print**
   - `AccessRestricted.tsx` fits within `h-dvh` / `min-h-dvh` (`overflow-hidden overflow-x-hidden`, `env(safe-area-inset-*)`) on desktop and mobile with centered institutional styling, Maktab metadata, and both `Return to Dashboard` and `Sign Out` actions grouped inside the card.
   - `AppLayout.tsx` locks horizontal overflow (`overflow-x-hidden`) and keeps `print:h-auto print:overflow-visible` so multi-page A4 printouts (`/results/:studentId`, `/reports`) never clip.

3. **Mobile Header, Drawer & Non-Overlapping Toasts**
   - Top bar keeps the hamburger drawer toggle, truncated single-line Maktab name, compact Academic Session selector, and desktop/tablet role pill free of clipping or awkward wrapping.
   - `ToastContainer` (`src/components/ui/StatCard.tsx`) stays at `z-40` top-anchored on mobile (`top-16 left-3 right-3`) below the `z-50` drawer so toasts never overlap the sidebar `Sign Out` button or overflow viewport edges.
   - No detached `fixed bottom-4 left-4` floating buttons anywhere in the app.

4. **Mobile Readability on Data Pages**
   - `/students` (`StudentsPage.tsx`) renders roomy mobile cards (`md:hidden`) and clean desktop tables (`hidden md:block`) with non-wrapping `Class` and `Fee Status` chips (`whitespace-nowrap`).
   - Forms, modals (`Modal.tsx`), tabs, and action buttons remain usable at 360px–430px widths.

5. **Clean Institutional Labels (No Developer Noise)**
   - Remove internal diagnostics (`Supabase Live Mode`, `Supabase Connection Diagnostics`, `VITE_SUPABASE_*` env badges) and raw personal developer usernames from sidebar footers and Settings UI; display crisp institutional role labels (`Maktab Admin` / `Umbrella Super Admin` + assigned Maktab name).

## Sign-Off Output Format
- **Status**: `PASS` | `CHANGES REQUIRED`
- **Checked Paths**: list exact reviewed files
- **Findings**: viewport breakpoint affected, visual/UX defect, and minimal fix
