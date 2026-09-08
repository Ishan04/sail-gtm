# Integrate CRM enrichment button into People

Open:

`app/(app)/people/page.tsx`

Add this import:

```ts
import { CrmEnrichmentButton } from "@/components/crm-enrichment-button";
```

Near the existing top actions (`Import from CRM`, `Discover with AI`, etc.), add:

```tsx
<CrmEnrichmentButton />
```

That is the only UI insertion required.

The button processes up to 20 CRM-imported contacts per click so it does not attempt to research the entire CRM in one huge request. Click it again until all missing imported records have been researched.

No Supabase migration is required.
