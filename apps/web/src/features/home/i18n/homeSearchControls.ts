import type { WebLocale } from '../../../config/locales'
import { normalizeWebLocale } from '../../../config/locales'

type HomeSearchLocale = WebLocale

export interface HomeSearchSyntaxExample {
  query: string
  desc: string
}

export interface HomeSearchControls {
  searchInputPlaceholder: string
  searchCommissions: string
  searchAndTagsLabel: string
  browseKeywordsTitle: string
  popular: string
  tags: string
  syntaxTitle: string
  syntaxExamples: HomeSearchSyntaxExample[]
  clear: string
  clearSearch: string
  loadArchivedCharacters: string
  revealArchived: string
  closeSearchPanel: string
  emptySearch: string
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
    searchInputPlaceholder: 'Search characters, artists, tags...',
    searchCommissions: 'Find commissions',
    searchAndTagsLabel: 'Find & tags',
    browseKeywordsTitle: 'Tags',
    popular: 'Popular',
    tags: 'Tags',
    syntaxTitle: 'Search syntax',
    syntaxExamples: [
      { query: 'Lucia 七市', desc: 'Both terms (AND)' },
      { query: 'Lucia | Studio K', desc: 'Either term (OR)' },
      { query: 'Lucia !Anon', desc: 'Exclude term (NOT)' },
    ],
    clear: 'Clear',
    clearSearch: 'Clear',
    loadArchivedCharacters: 'Show works',
    revealArchived: 'Show works',
    closeSearchPanel: 'Close',
    emptySearch: 'No works match this query.',
    searchIndexLoadFailed: 'Search index could not be loaded.',
    retrySearchIndex: 'Retry',
    listHydrationFailed: 'Filtering is unavailable until the listing finishes loading.',
    fuseSearchDegraded: 'Fuzzy search failed to load; results may be incomplete.',
    searchSyntaxHint: 'space AND   | OR   ! exclude',
    searchBrowseHint: 'Select a term or type to filter',
    searchTypingHint: '↑↓ navigate   ↵ apply   esc close',
    sourceCharacter: 'character',
    sourceCreator: 'artist',
    sourceKeyword: 'keyword',
    sourceDate: 'date',
    sourcePrefix: 'in',
    formatMatchCount: count => `${count} ${count === 1
      ? 'work'
      : 'works'}`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `Search results: ${matchedCount} of ${entriesCount} commissions shown.`,
    formatSearchClearedStatus: entriesCount =>
      `Search cleared. Showing all ${entriesCount} commissions.`,
    formatHiddenArchivedResultsNotice: count =>
      `${count} more in archived`,
  },
  'zh-tw': {
    searchInputPlaceholder: '搜尋角色、繪師或標籤...',
    searchCommissions: '搜尋委託',
    searchAndTagsLabel: '搜尋與標籤',
    browseKeywordsTitle: '標籤',
    popular: '常用標籤',
    tags: '標籤',
    syntaxTitle: '搜尋語法',
    syntaxExamples: [
      { query: 'Lucia 七市', desc: '同時符合（AND）' },
      { query: 'Lucia | Studio K', desc: '任一符合（OR）' },
      { query: 'Lucia !Anon', desc: '排除條件（NOT）' },
    ],
    clear: '清除',
    clearSearch: '清除',
    loadArchivedCharacters: '展開作品',
    revealArchived: '展開作品',
    closeSearchPanel: '關閉',
    emptySearch: '找不到符合條件的作品。',
    searchIndexLoadFailed: '無法載入搜尋索引。',
    retrySearchIndex: '重試',
    listHydrationFailed: '列表尚未完成互動初始化，目前無法套用篩選。',
    fuseSearchDegraded: '模糊搜尋載入失敗，目前無法顯示完整結果。',
    searchSyntaxHint: '空格 AND   | OR   ! 排除',
    searchBrowseHint: '點選詞條或輸入以篩選',
    searchTypingHint: '↑↓ 選擇   ↵ 套用   esc 關閉',
    sourceCharacter: '角色',
    sourceCreator: '繪師',
    sourceKeyword: '關鍵字',
    sourceDate: '日期',
    sourcePrefix: '於',
    formatMatchCount: count => `${count} 筆結果`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `搜尋結果：顯示 ${matchedCount} / ${entriesCount} 筆委託。`,
    formatSearchClearedStatus: entriesCount => `已清除搜尋，顯示全部 ${entriesCount} 筆委託。`,
    formatHiddenArchivedResultsNotice: count => `另有 ${count} 筆在停更角色`,
  },
  'ja': {
    searchInputPlaceholder: 'キャラクター、作者、タグで探す...',
    searchCommissions: 'コミッションを探す',
    searchAndTagsLabel: '検索とタグ',
    browseKeywordsTitle: 'タグ',
    popular: 'おすすめ',
    tags: 'タグ',
    syntaxTitle: '検索構文',
    syntaxExamples: [
      { query: 'Lucia 七市', desc: '両方を含む（AND）' },
      { query: 'Lucia | Studio K', desc: 'いずれかを含む（OR）' },
      { query: 'Lucia !Anon', desc: '除外する（NOT）' },
    ],
    clear: 'クリア',
    clearSearch: 'クリア',
    loadArchivedCharacters: '作品をひらく',
    revealArchived: '作品をひらく',
    closeSearchPanel: '閉じる',
    emptySearch: '一致する作品がありません。',
    searchIndexLoadFailed: '検索インデックスを読み込めませんでした。',
    retrySearchIndex: '再試行',
    listHydrationFailed: 'リストの初期化に失敗したため、絞り込みを適用できません。',
    fuseSearchDegraded: 'あいまい検索の読み込みに失敗したため、結果を表示できません。',
    searchSyntaxHint: 'スペース AND   | OR   ! 除外',
    searchBrowseHint: '語句を選ぶか入力して絞り込み',
    searchTypingHint: '↑↓ 選択   ↵ 適用   esc 閉じる',
    sourceCharacter: 'キャラクター',
    sourceCreator: '作者',
    sourceKeyword: 'キーワード',
    sourceDate: '日付',
    sourcePrefix: '対象',
    formatMatchCount: count => `${count} 件`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `検索結果：${entriesCount}件中 ${matchedCount}件を表示。`,
    formatSearchClearedStatus: entriesCount => `検索をクリアしました。全 ${entriesCount}件を表示。`,
    formatHiddenArchivedResultsNotice: count => `アーカイブに ${count} 件`,
  },
}

export function resolveHomeSearchControls(locale?: string | null) {
  return HOME_SEARCH_CONTROLS[normalizeWebLocale(locale)]
}
