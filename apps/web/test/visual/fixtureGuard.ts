import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'

// Must match the first character's English slug in apps/admin-worker/scripts/webVisualFixture.ts.
// Checking by `data-dir-section-id` stays valid across `/`, `/ja/`, and `/zh-tw/` because section
// slugs are always derived from canonical English `character.name`.
const FIXTURE_CHARACTER_SECTION_ID = 'lumi-verde'

// A reused orphan server (reuseExistingServer) may still serve real data; fail loudly before any layout assertion
// or screenshot instead of producing real-data output.
export async function expectFixtureData(page: Page) {
  await expect(
    page.locator(`#dir-names-character a[data-dir-section-id="${FIXTURE_CHARACTER_SECTION_ID}"]`).first(),
    'page is not rendering the visual fixture; a stale non-fixture server may be running on the port',
  ).toBeAttached()
}
