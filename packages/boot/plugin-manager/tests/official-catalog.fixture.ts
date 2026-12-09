/**
 * Stand-in Official on-demand entry for the manager tests.
 *
 * This fork ships no on-demand bundle, so the generated catalog is empty and
 * the manager's official-install path has no entry to drive. The cases use one
 * entry by name, so they mock the catalog with this fixture. Its package name is
 * not part of the installation, which the selection cases require: a shipped
 * bundle would be admitted for another reason and hide the conflict they exercise.
 */

import type { OfficialBundleCatalogEntry } from '@deepseek-ai/dsh-official-bundles'

/** The fixture entry the mocked catalog offers. */
export const FIXTURE_OFFICIAL_ON_DEMAND_CATALOG: readonly OfficialBundleCatalogEntry[] = [
  {
    packageName: '@deepseek-ai/dsh-on-demand-bundle',
    platforms: ['darwin', 'win32'],
    listedByDefault: false,
    meta: {
      title: { en: 'On-demand bundle' },
      description: { en: 'A bundle the catalog offers for installation.' },
      icon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIzNiIgaGVpZ2h0PSIzNiIgdmlld0JveD0iMCAwIDM2IDM2Ij48cmVjdCB3aWR0aD0iMzYiIGhlaWdodD0iMzYiIHJ4PSI4IiBmaWxsPSIjNTI2OUUxIi8+PC9zdmc+',
    },
  },
]
