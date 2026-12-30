import type { WebLocale } from '../../../config/locales'
import { normalizeWebLocale } from '../../../config/locales'

type HomeSearchLocale = WebLocale

export interface HomeSearchSyntaxExample {
  query: string
  desc: string
}

export interface HomeSearchControls {
  findHeading: string
  charactersLabel: string
  artistsLabel: string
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
    findHeading: 'Find',
    charactersLabel: 'Characters',
    artistsLabel: 'Artists',
    searchInputPlaceholder: 'Characters, artists, or tags',
    searchCommissions: 'Search works',
    searchAndTagsLabel: 'Search and tags',
    browseKeywordsTitle: 'Tags',
    popular: 'Popular tags',
    tags: 'Tags',
    syntaxTitle: 'Search tips',
    syntaxExamples: [
      { query: 'Lucia 七市', desc: 'Match both' },
      { query: 'Lucia | 七市', desc: 'Match either' },
      { query: 'Lucia !七市', desc: 'Exclude the second term' },
    ],
    clear: 'Clear',
    clearSearch: 'Clear search',
    loadArchivedCharacters: 'Show works',
    revealArchived: 'Show works',
    closeSearchPanel: 'Close',
    emptySearch: 'No matching works.',
    searchIndexLoadFailed: 'Search couldn’t load.',
    retrySearchIndex: 'Retry',
    listHydrationFailed: 'Filtering is unavailable. Please try again.',
    fuseSearchDegraded: 'Fuzzy search is unavailable. The list hasn’t been filtered.',
    searchSyntaxHint: 'Space for both, | for either, ! to exclude',
    searchBrowseHint: 'Choose a term or start typing',
    searchTypingHint: '↑↓ Select   Enter Apply   Esc Close',
    sourceCharacter: 'character',
    sourceCreator: 'artist',
    sourceKeyword: 'tag',
    sourceDate: 'date',
    sourcePrefix: 'in',
    formatMatchCount: count => `${count} ${count === 1
      ? 'work'
      : 'works'}`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `Showing ${matchedCount} of ${entriesCount} ${entriesCount === 1
        ? 'work'
        : 'works'}.`,
    formatSearchClearedStatus: entriesCount =>
      `Search cleared. Showing ${entriesCount} ${entriesCount === 1
        ? 'work'
        : 'works'}.`,
    formatHiddenArchivedResultsNotice: count =>
      `${count} more in the archive`,
  },
  'zh-tw': {
    findHeading: '搜尋',
    charactersLabel: '角色',
    artistsLabel: '繪師',
    searchInputPlaceholder: '搜尋角色、繪師或標籤',
    searchCommissions: '搜尋作品',
    searchAndTagsLabel: '搜尋與標籤',
    browseKeywordsTitle: '標籤',
    popular: '熱門標籤',
    tags: '標籤',
    syntaxTitle: '搜尋技巧',
    syntaxExamples: [
      { query: 'Lucia 七市', desc: '同時符合兩者' },
      { query: 'Lucia | 七市', desc: '符合任一項' },
      { query: 'Lucia !七市', desc: '排除後者' },
    ],
    clear: '清除',
    clearSearch: '清除搜尋',
    loadArchivedCharacters: '展開作品',
    revealArchived: '展開作品',
    closeSearchPanel: '關閉',
    emptySearch: '沒有符合條件的作品。',
    searchIndexLoadFailed: '無法載入搜尋資料。',
    retrySearchIndex: '重試',
    listHydrationFailed: '目前無法篩選作品，請再試一次。',
    fuseSearchDegraded: '目前無法使用模糊搜尋，作品列表尚未套用篩選。',
    searchSyntaxHint: '空格表示同時符合，| 表示任一項，! 表示排除',
    searchBrowseHint: '選擇標籤或輸入搜尋內容',
    searchTypingHint: '↑↓ 選擇   Enter 套用   Esc 關閉',
    sourceCharacter: '角色',
    sourceCreator: '繪師',
    sourceKeyword: '標籤',
    sourceDate: '日期',
    sourcePrefix: '於',
    formatMatchCount: count => `${count} 件作品`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `共 ${entriesCount} 件作品，符合條件的有 ${matchedCount} 件。`,
    formatSearchClearedStatus: entriesCount => `已清除搜尋，目前顯示 ${entriesCount} 件作品。`,
    formatHiddenArchivedResultsNotice: count => `已封存角色另有 ${count} 件作品`,
  },
  'ja': {
    findHeading: '探す',
    charactersLabel: 'キャラクター',
    artistsLabel: '作者',
    searchInputPlaceholder: 'キャラクター、作者、タグで検索',
    searchCommissions: '作品を検索',
    searchAndTagsLabel: '検索とタグ',
    browseKeywordsTitle: 'タグ',
    popular: '人気のタグ',
    tags: 'タグ',
    syntaxTitle: '検索のヒント',
    syntaxExamples: [
      { query: 'Lucia 七市', desc: '両方を含む' },
      { query: 'Lucia | 七市', desc: 'どちらかを含む' },
      { query: 'Lucia !七市', desc: '後者を除く' },
    ],
    clear: 'クリア',
    clearSearch: '検索をクリア',
    loadArchivedCharacters: '作品をひらく',
    revealArchived: '作品をひらく',
    closeSearchPanel: '閉じる',
    emptySearch: '該当する作品はありません。',
    searchIndexLoadFailed: '検索データを読み込めませんでした。',
    retrySearchIndex: 'もう一度試す',
    listHydrationFailed: '作品を絞り込めませんでした。もう一度お試しください。',
    fuseSearchDegraded: 'あいまい検索を利用できないため、作品を絞り込んでいません。',
    searchSyntaxHint: '空白で絞り込み、|でいずれか、!で除外',
    searchBrowseHint: '項目を選ぶか、検索語を入力してください',
    searchTypingHint: '↑↓ 選択   Enter 決定   Esc 閉じる',
    sourceCharacter: 'キャラクター',
    sourceCreator: '作者',
    sourceKeyword: 'タグ',
    sourceDate: '日付',
    sourcePrefix: '対象',
    formatMatchCount: count => `${count}点`,
    formatSearchResultsStatus: (matchedCount, entriesCount) =>
      `全${entriesCount}点のうち${matchedCount}点を表示しています。`,
    formatSearchClearedStatus: entriesCount => `検索をクリアしました。${entriesCount}点を表示しています。`,
    formatHiddenArchivedResultsNotice: count => `アーカイブにほか${count}点`,
  },
}

export function resolveHomeSearchControls(locale?: string | null) {
  return HOME_SEARCH_CONTROLS[normalizeWebLocale(locale)]
}
