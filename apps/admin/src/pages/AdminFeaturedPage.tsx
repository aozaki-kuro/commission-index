import type {
  AdminBootstrapData,
  AdminCommissionSearchRow,
  CharacterRow,
  CreatorAliasRow,
  HomeOpeningPlateAdminData,
  HomeSuggestionAdminData,
} from '@commission-index/domain'
import { useCallback, useEffect } from 'react'
import { AdminBootstrapStatus } from '../components/AdminBootstrapStatus'
import { AdminSuggestionDashboard } from '../components/AdminSuggestionDashboard'
import { OpeningPlateDashboard } from '../components/featured/OpeningPlateDashboard'
import { useAdminResource } from '../hooks/useAdminResource'
import { subscribeToDataUpdates } from '../lib/dataUpdateSignal'

const emptyCharacters: CharacterRow[] = []
const emptySearchRows: AdminCommissionSearchRow[] = []
const emptyCreatorAliases: CreatorAliasRow[] = []
const emptyKeywords: string[] = []

const bootstrapCacheKey = '/api/admin/bootstrap'
const suggestionCacheKey = '/api/admin/suggestion'

export function AdminFeaturedPage() {
  const [bootstrapState, reloadBootstrap, patchBootstrapPayload] = useAdminResource<AdminBootstrapData>(
    bootstrapCacheKey,
    'Failed to load collection data.',
  )
  const [suggestionState, reloadSuggestion] = useAdminResource<HomeSuggestionAdminData>(
    suggestionCacheKey,
    'Failed to load suggestion data.',
  )

  const reloadAll = useCallback(() => {
    reloadBootstrap()
    reloadSuggestion()
  }, [reloadBootstrap, reloadSuggestion])

  const handleOpeningPlateSaved = useCallback((nextOpeningPlate: HomeOpeningPlateAdminData) => {
    patchBootstrapPayload(current => current
      ? {
          ...current,
          homeOpeningPlate: nextOpeningPlate,
        }
      : current)
    reloadBootstrap()
  }, [patchBootstrapPayload, reloadBootstrap])

  useEffect(() => subscribeToDataUpdates(reloadAll), [reloadAll])

  const hasBootstrapError = Boolean(bootstrapState.errorMessage)
  const hasSuggestionError = Boolean(suggestionState.errorMessage)
  const combinedError = bootstrapState.errorMessage ?? suggestionState.errorMessage
  const failingResourcesHaveCache = (!hasBootstrapError || bootstrapState.payload !== null)
    && (!hasSuggestionError || suggestionState.payload !== null)
  const retryFailing = hasBootstrapError && hasSuggestionError
    ? reloadAll
    : hasBootstrapError
      ? reloadBootstrap
      : reloadSuggestion

  return (
    <>
      <AdminBootstrapStatus
        errorMessage={combinedError}
        isLoading={(hasBootstrapError && bootstrapState.isLoading) || (hasSuggestionError && suggestionState.isLoading)}
        hasPayload={failingResourcesHaveCache}
        onRetry={retryFailing}
      />
      <OpeningPlateDashboard
        characters={bootstrapState.payload?.characters ?? emptyCharacters}
        commissionSearchRows={bootstrapState.payload?.commissionSearchRows ?? emptySearchRows}
        creatorAliases={bootstrapState.payload?.creatorAliases ?? emptyCreatorAliases}
        homeOpeningPlate={bootstrapState.payload?.homeOpeningPlate ?? null}
        isReady={bootstrapState.payload !== null}
        isLoading={bootstrapState.isLoading}
        onSaved={handleOpeningPlateSaved}
      />
      <AdminSuggestionDashboard
        featuredKeywords={suggestionState.payload?.featuredKeywords ?? emptyKeywords}
        keywordOptions={suggestionState.payload?.keywordOptions ?? emptyKeywords}
        isReady={suggestionState.payload !== null}
        isLoading={suggestionState.isLoading}
      />
    </>
  )
}
