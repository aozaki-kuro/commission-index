import type { WebLocale } from '../../../config/locales'
import { normalizeWebLocale } from '../../../config/locales'

type HomeSearchLocale = WebLocale

export interface HomeSearchControls {
  searchInputPlaceholder: string
  searchCommissions: string
  searchAndTagsLabel: string
  browseKeywordsTitle: string
  clearSearch: string
  loadArchivedCharacters: string
  closeSearchPanel: string
  searchIndexLoadFailed: string
  retrySearchIndex: string
  listHydrationFailed: string
  fuseSearchDegraded: string
  searchSyntaxHint: string
  searchBrowseHint: string
  searchTypingHint: string
  sourceCharacter: string
  sourceCreator: string
  sourceKeyword: string
  sourceDate: string
  sourcePrefix: string
  formatMatchCount: (count: number) => string
  formatSearchResultsStatus: (matchedCount: number, entriesCount: number) => string
  formatSearchClearedStatus: (entriesCount: number) => string
  formatHiddenArchivedResultsNotice: (count: number) => string
}

const HOME_SEARCH_CONTROLS: Record<HomeSearchLocale, HomeSearchControls> = {
  'en': {
    searchInputPlaceholder: 'Search works, artists, tags...',
    searchCommissions: 'Search commissions',
    searchAndTagsLabel: 'Search & Tags',
    browseKeywordsTitle: 'Tags',
    clearSearch: 'Clear search',
    loadArchivedCharacters: 'Load',
    closeSearchPanel: 'Close',
    searchIndexLoadFailed: 'Search index could not be loaded.',
    retrySearchIndex: 'Retry',
    listHydrationFailed: 'Filtering is unavailable until the listing finishes loading.',
    fuseSearchDegraded: 'Fuzzy search failed to load; results may be incomplete.',
    searchSyntaxHint: 'space AND · | OR · ! exclude',
    searchBrowseHint: 'click chip or type to filter',
    searchTypingHint: '↑↓ navigate · ↵ apply · esc close',
    sourceCharacter: 'character',
    sourceCreator: 'creator',
    sourceKeyword: 'keyword',
    sourceDate: 'date',
    sourcePrefix: 'in',
    formatMatchCount: count => `${count} ${count === 1
      ? 'match'
      : 'matches'}`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `Search results: ${matchedCount} of ${entriesCount} commissions shown.`,
    formatSearchClearedStatus: entriesCount =>
      `Search cleared. Showing all ${entriesCount} commissions.`,
    formatHiddenArchivedResultsNotice: count =>
      `${count} archived match${count === 1
        ? ''
        : 'es'} hidden.`,
  },
  'zh-tw': {
    searchInputPlaceholder: '搜尋角色、繪師或標籤...',
    searchCommissions: '搜尋委託',
    searchAndTagsLabel: '搜尋與標籤',
    browseKeywordsTitle: '標籤',
    clearSearch: '清除搜尋',
    loadArchivedCharacters: '載入',
    closeSearchPanel: '關閉',
    searchIndexLoadFailed: '無法載入搜尋索引。',
    retrySearchIndex: '重試',
    listHydrationFailed: '列表尚未完成互動初始化，目前無法套用篩選。',
    fuseSearchDegraded: '模糊搜尋載入失敗，目前無法顯示完整結果。',
    searchSyntaxHint: '空格 AND · | OR · ! 排除',
    searchBrowseHint: '點擊標籤或輸入以篩選',
    searchTypingHint: '↑↓ 選擇 · ↵ 套用 · esc 關閉',
    sourceCharacter: '角色',
    sourceCreator: '繪師',
    sourceKeyword: '關鍵字',
    sourceDate: '日期',
    sourcePrefix: '於',
    formatMatchCount: count => `${count} 筆`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `搜尋結果：顯示 ${matchedCount} / ${entriesCount} 筆委託。`,
    formatSearchClearedStatus: entriesCount => `已清除搜尋，顯示全部 ${entriesCount} 筆委託。`,
    formatHiddenArchivedResultsNotice: count => `另有 ${count} 筆停更結果未展開。`,
  },
  'ja': {
    searchInputPlaceholder: 'キャラ・作者・タグを検索...',
    searchCommissions: 'コミッションを検索',
    searchAndTagsLabel: '検索とタグ',
    browseKeywordsTitle: 'タグ',
    clearSearch: '検索をクリア',
    loadArchivedCharacters: '読み込む',
    closeSearchPanel: '閉じる',
    searchIndexLoadFailed: '検索インデックスを読み込めませんでした。',
    retrySearchIndex: '再試行',
    listHydrationFailed: 'リストの初期化に失敗したため、絞り込みを適用できません。',
    fuseSearchDegraded: 'あいまい検索の読み込みに失敗したため、結果を表示できません。',
    searchSyntaxHint: 'スペース AND · | OR · ! 除外',
    searchBrowseHint: 'タグ選択または入力で絞り込み',
    searchTypingHint: '↑↓ 選択 · ↵ 適用 · esc 閉じる',
    sourceCharacter: 'キャラクター',
    sourceCreator: '作者',
    sourceKeyword: 'キーワード',
    sourceDate: '日付',
    sourcePrefix: '対象',
    formatMatchCount: count => `${count}件`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `検索結果：${entriesCount}件中 ${matchedCount}件を表示。`,
    formatSearchClearedStatus: entriesCount => `検索をクリアしました。全 ${entriesCount}件を表示。`,
    formatHiddenArchivedResultsNotice: count => `停止中の一致 ${count} 件が未展開です。`,
  },
}

export function resolveHomeSearchControls(locale?: string | null) {
  return HOME_SEARCH_CONTROLS[normalizeWebLocale(locale)]
}
