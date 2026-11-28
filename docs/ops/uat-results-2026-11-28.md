# UAT results — 2026-11-28

Operator-run go-live tests for SOM ERP (process: [go-live-process.md](./go-live-process.md)).

## Summary

| Area | Result | Notes |
| --- | --- | --- |
| Lint | **PASS** | 0 errors · 32 warnings (hooks) |
| Typecheck | **PASS** | `tsc --noEmit` |
| Vitest unit | **PASS** | After fixing launcher-doors + lite-close-pass1 (1147+ tests) |
| Vitest erp-readiness + cycle docs | **PASS** | 19 tests |
| DB UAT: buy → stock → sell → TB | **PASS** | Rolled back — live companies untouched |
| Playwright cycle smoke | **PASS** | path docs + staff login; authenticated walk **SKIP** (no `E2E_EMAIL`) |
| Production deploy | **PASS** | `dpl_EqPkbGDTTJq4YgCae7GTTxKdaSuP` Ready |
| Production `/api/health` | **PASS** | `{"ok":true}` |
| Staff login page | **PASS** | `/login/staff` loads |

**Overall Day-1 core cycle (ledger):** **PASS**  
**Full browser clerk walk:** blocked until E2E credentials are set.

---

## Live URLs

| Role | URL |
| --- | --- |
| Production deployment | https://blue-plastic-a1xr90dcf-aysaryare-7697.vercel.app |
| Project alias | https://blue-plastic-aysaryare-7697.vercel.app |
| Inspect | https://vercel.com/aysaryare-7697/blue-plastic/EqPkbGDTTJq4YgCae7GTTxKdaSuP |

**Note:** Deployment Protection (Vercel Authentication) is enabled — visitors may need a Vercel login unless Protection is turned off or a public domain is attached.

---

## Fixes applied this run

1. `tests/launcher-doors.test.ts` — added education / hospital / hospitality / snapshots doors.
2. `tests/lite-close-pass1.test.ts` — manufacturing scope string → `Weekday capacity overload flag`.
3. `vercel.json` — removed Hobby-blocked `*/5` keep-warm cron (blocks deploy on Hobby).

---

## Gaps before full go-live sign-off

1. [ ] Set `E2E_EMAIL` + `E2E_PASSWORD` → authenticated Playwright walk  
2. [ ] Turn off Deployment Protection **or** add a public custom domain for end users  
3. [ ] Pick Day 1 company + fill §2.2 scope in go-live-process  
4. [ ] Commit remaining local WIP (print/login/PDF) then redeploy from `main` if those changes must go live  

---

## Re-run commands

```powershell
pnpm verify
pnpm exec vitest run tests/erp-readiness.test.ts tests/e2e-accounting-cycle.test.ts tests/wave-f-deepen.test.ts
pnpm exec playwright test e2e/cycle-smoke.spec.ts
$env:ALLOW_DB_TESTS="1"; $env:NODE_TLS_REJECT_UNAUTHORIZED="0"; pnpm exec vitest run tests/uat-operating-cycle.test.ts
npx vercel --prod --yes
```
