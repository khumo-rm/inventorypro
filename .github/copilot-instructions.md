# InventoryPro Workspace Notes

- React + TypeScript + Vite app. Keep inventory rules in `src/inventory.ts` and UI concerns in React components.
- Validate stock and product input through shared domain helpers; never permit negative/fractional quantities or duplicate SKUs.
- Demo mode uses browser `localStorage`; the Clerk-backed shared inventory uses the TypeScript API and PostgreSQL. Never treat demo storage as live inventory.
- Run `npm test`, `npm run lint`, and `npm run build` before considering a change complete.
