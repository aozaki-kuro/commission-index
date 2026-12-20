import type { WebLocale } from '../../../config/locales'
import { normalizeWebLocale } from '../../../config/locales'

type HomeSearchLocale = WebLocale

export interface HomeSearchControls {
  searchPlaceholder: string
  searchInputPlaceholder: string
  searchCommissions: string
  searchAndTagsLabel: string
  browseKeywordsLabel: string
  browseKeywordsTitle: string
  addFilterLabel: string
  clearSearch: string
  copySearchUrl: string
  searchUrlCopied: string
  searchUrlCopyFailed: string
  loadArchivedCharacters: string
  closeSearchPanel: string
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
    searchPlaceholder: 'Search',
    searchInputPlaceholder: 'Search works, artists, tags...',
    searchCommissions: 'Search commissions',
    searchAndTagsLabel: 'Search & Tags',
    browseKeywordsLabel: 'All',
    browseKeywordsTitle: 'Tags',
    addFilterLabel: '+ Filter',
    clearSearch: 'Clear search',
    copySearchUrl: 'Copy search URL',
    searchUrlCopied: 'Search URL copied',
    searchUrlCopyFailed: 'Failed to copy search URL.',
    loadArchivedCharacters: 'Load',
    closeSearchPanel: 'Close',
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
    searchPlaceholder: '搜尋',
    searchInputPlaceholder: '搜尋角色、繪師或標籤...',
    searchCommissions: '搜尋委託',
    searchAndTagsLabel: '搜尋與標籤',
    browseKeywordsLabel: '全部',
    browseKeywordsTitle: '標籤',
    addFilterLabel: '+ 篩選',
    clearSearch: '清除搜尋',
    copySearchUrl: '複製搜尋網址',
    searchUrlCopied: '已複製搜尋網址',
    searchUrlCopyFailed: '複製搜尋網址失敗。',
    loadArchivedCharacters: '載入',
    closeSearchPanel: '關閉',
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
    searchPlaceholder: '検索',
    searchInputPlaceholder: 'キャラ・作者・タグを検索...',
    searchCommissions: 'コミッションを検索',
    searchAndTagsLabel: '検索とタグ',
    browseKeywordsLabel: 'すべて',
    browseKeywordsTitle: 'タグ',
    addFilterLabel: '+ 絞り込み',
    clearSearch: '検索をクリア',
    copySearchUrl: '検索URLをコピー',
    searchUrlCopied: '検索URLをコピーしました',
    searchUrlCopyFailed: '検索URLのコピーに失敗しました。',
    loadArchivedCharacters: '読み込む',
    closeSearchPanel: '閉じる',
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

export const normalizeHomeSearchLocale: (locale?: string | null) => HomeSearchLocale = normalizeWebLocale

export function resolveHomeSearchControls(locale?: string | null) {
  return HOME_SEARCH_CONTROLS[normalizeHomeSearchLocale(locale)]
}
