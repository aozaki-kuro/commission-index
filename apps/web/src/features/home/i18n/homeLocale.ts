import { normalizeWebLocale, WEB_LOCALES } from '../../../config/locales'

type HomeLocale = (typeof WEB_LOCALES)[number]

export interface HomeLocaleOption {
  locale: HomeLocale
  label: string
  shortLabel?: string
  href: string
}

export interface HomeLocaleMessages {
  lang: string
  localeLabel: string
  localeShortLabel: string
  localeSwitcherLabel: string
  meta: {
    title: string
    description: string
  }
  description: {
    heading: string
    verticalSeal: string
    introductionTitle: string
    previewTextBeforeRss: string
    previewTextAfterRss: string
    rssLinkLabel: string
    supportIllustratorsText: string
    contactTextBeforeOdaibako: string
    odaibakoLinkLabel: string
    contactTextBetweenLinks: string
    emailLinkLabel: string
    contactTextAfterEmail: string
  }
  update: {
    recentUpdates: string
    noActiveUpdatesFound: string
    lastUpdate: string
    formatTotalCommissions: (count: number) => string
  }
  footer: {
    rightsLines: string[]
    obscuredNames: string
    noIndexing: string
    notice: string
  }
  listing: {
    toBeAnnounced: string
    sourceImageNotFound: string
    designLink: string
    wantThis: string
    wantThisTitle: string
    wantThisRecorded: string
    wantThisRecordedTitle: string
    anonymousCreator: string
    copyrightNotice: string
    emptySearch: string
    formatPartLabel: (partNumber: number) => string
    formatWorkCount: (count: number) => string
  }
  warning: {
    title: string
    srDescription: string
    contentLine1: string
    contentLine2: string
    barAriaLabel: string
    barMessage: string
    noscriptMessage: string
    lockedPreviewAlt: string
    confirmAge: string
  }
  controls: {
    index: string
    find: string
    about: string
    close: string
    clear: string
    toggleTheme: string
    spineCharacters: string
    spineChronology: string
    spineAriaLabel: string
    directoryAriaLabel: string
    orderAriaLabel: string
    openDirectoryAndSearch: string
    tags: string
    search: string
    browseKeywordsButton: string
    backToTop: string
    byCharacter: string
    byDate: string
    closeNavigationMenu: string
    openNavigationMenu: string
    loadArchivedCharacters: string
    archivedCharactersCollapsedTitle: string
    archivedCharactersCollapsedHint: string
    archivedFolioTitle: string
    archivedFolioExpand: string
    archivedFolioCollapse: string
    archivedFolioLoading: string
    activeCharacters: string
    archivedCharacters: string
    browseCharacters: string
    browseArtists: string
    timelineTitle: string
    noActiveCharacters: string
    noArchivedCharacters: string
    formatArchivedCharacterCount: (count: number) => string
    formatArchivedWorkCount: (count: number) => string
    formatCollapsedArchivedSummary: (characterCount: number, commissionCount: number) => string
  }
}

export const HOME_LOCALE_SHORT_LABELS: Record<HomeLocale, string> = {
  'en': 'EN',
  'zh-tw': '繁',
  'ja': '日',
}

const HOME_LOCALE_MESSAGES: Record<HomeLocale, HomeLocaleMessages> = {
  'en': {
    lang: 'en',
    localeLabel: 'EN',
    localeShortLabel: 'EN',
    localeSwitcherLabel: 'Language',
    meta: {
      title: 'Commission Index',
      description: 'A personal collection of illustrations I’ve commissioned. For ages 18 and over. Please do not repost.',
    },
    description: {
      heading: 'Commission Index',
      verticalSeal: '委託索引',
      introductionTitle: 'About this collection',
      previewTextBeforeRss:
        'This collection features previews, with links to the artists’ original posts where available. Follow new additions via ',
      previewTextAfterRss: '.',
      rssLinkLabel: 'RSS',
      supportIllustratorsText:
        'These are illustrations I’ve commissioned over the years. If a piece catches your eye, please consider following and supporting the artist.',
      contactTextBeforeOdaibako: 'You can reach me via ',
      odaibakoLinkLabel: 'Odaibako',
      contactTextBetweenLinks: ' or ',
      emailLinkLabel: 'email',
      contactTextAfterEmail:
        '. I don’t reply to requests to publish or share these illustrations.',
    },
    update: {
      recentUpdates: 'Recent updates',
      noActiveUpdatesFound: 'No new works yet.',
      lastUpdate: 'Recent updates',
      formatTotalCommissions: count => `${count} ${count === 1
        ? 'work'
        : 'works'}`,
    },
    footer: {
      rightsLines: [
        'Rights to works commissioned through Skeb remain with the artists and the respective rights holders.',
      ],
      obscuredNames: 'Some character names are partially obscured, and some artists’ names are withheld.',
      noIndexing: 'This site asks search engines not to index its pages.',
      notice:
        'Rights to works commissioned through Skeb remain with the artists and the respective rights holders. Some character names are partially obscured, and some artists’ names are withheld. This site asks search engines not to index its pages.',
    },
    listing: {
      toBeAnnounced: 'No works yet',
      sourceImageNotFound: 'Preview unavailable',
      designLink: 'Character sheet',
      wantThis: 'Interested',
      wantThisTitle: 'I’d like to see the full illustration',
      wantThisRecorded: 'Noted',
      wantThisRecordedTitle: 'Your interest has been noted.',
      anonymousCreator: 'Artist undisclosed',
      copyrightNotice: 'Preview only. Please do not repost.',
      emptySearch: 'No matching works.',
      formatPartLabel: partNumber => `Part ${partNumber}`,
      formatWorkCount: count => `${count} ${count === 1
        ? 'work'
        : 'works'}`,
    },
    warning: {
      title: 'Age confirmation',
      srDescription: 'Confirm your age to view the illustrations.',
      contentLine1: 'You must be 18 or older to view this site.',
      contentLine2: 'If you’re under 18, please leave this site.',
      barAriaLabel: 'Age confirmation',
      barMessage: 'Artwork for ages 18+',
      noscriptMessage: 'Enable JavaScript to confirm your age and view the artwork.',
      lockedPreviewAlt: 'Age-restricted illustration',
      confirmAge: 'I’m 18 or older',
    },
    controls: {
      index: 'Index',
      find: 'Find',
      about: 'About',
      close: 'Close',
      clear: 'Clear',
      toggleTheme: 'Toggle theme',
      spineCharacters: 'Characters',
      spineChronology: 'Chronology',
      spineAriaLabel: 'Collection navigation',
      directoryAriaLabel: 'Collection index',
      orderAriaLabel: 'Browse works',
      openDirectoryAndSearch: 'Open collection index',
      tags: 'Tags',
      search: 'Find',
      browseKeywordsButton: 'Browse tags',
      backToTop: 'Back to top',
      byCharacter: 'By character',
      byDate: 'By date',
      closeNavigationMenu: 'Close navigation menu',
      openNavigationMenu: 'Open navigation menu',
      loadArchivedCharacters: 'Show works',
      archivedCharactersCollapsedTitle: 'Archived characters',
      archivedCharactersCollapsedHint: 'Expand to browse these works.',
      archivedFolioTitle: 'Earlier works',
      archivedFolioExpand: 'Show works',
      archivedFolioCollapse: 'Hide works',
      archivedFolioLoading: 'Loading works…',
      activeCharacters: 'Current',
      archivedCharacters: 'Archived',
      browseCharacters: 'Characters',
      browseArtists: 'Artists',
      timelineTitle: 'Chronology',
      noActiveCharacters: 'No characters to display.',
      noArchivedCharacters: 'No archived characters.',
      formatArchivedCharacterCount: count => `${count} ${count === 1
        ? 'character'
        : 'characters'}`,
      formatArchivedWorkCount: count => `${count} ${count === 1
        ? 'work'
        : 'works'}`,
      formatCollapsedArchivedSummary: (characterCount, commissionCount) =>
        `${characterCount} character${characterCount === 1
          ? ''
          : 's'} / ${commissionCount} work${commissionCount === 1
          ? ''
          : 's'}`,
    },
  },
  'zh-tw': {
    lang: 'zh-Hant-TW',
    localeLabel: '繁體中文',
    localeShortLabel: '繁',
    localeSwitcherLabel: '語言',
    meta: {
      title: '委託索引',
      description: '這裡收藏了我委託繪師創作的插畫。僅限年滿 18 歲者瀏覽，請勿轉載。',
    },
    description: {
      // Avoid duplicating `委託索引` beside the vertical seal on the right.
      heading: 'Commission Index',
      verticalSeal: '委託索引',
      introductionTitle: '關於這份收藏',
      previewTextBeforeRss:
        '本站僅提供作品預覽。若繪師有公開發表，也會附上原始貼文的連結。歡迎透過 ',
      previewTextAfterRss: ' 訂閱更新。',
      rssLinkLabel: 'RSS',
      supportIllustratorsText:
        '這裡收藏了我這些年委託繪師繪製的插畫。若有喜歡的作品，也歡迎追蹤並支持繪師。',
      contactTextBeforeOdaibako: '如需聯絡我，歡迎使用 ',
      odaibakoLinkLabel: 'Odaibako',
      contactTextBetweenLinks: ' 或',
      emailLinkLabel: '電子郵件',
      contactTextAfterEmail: '。恕不回覆要求公開或提供作品的來信。',
    },
    update: {
      recentUpdates: '近期更新',
      noActiveUpdatesFound: '目前沒有新作品。',
      lastUpdate: '近期更新',
      formatTotalCommissions: count => `共 ${count} 件作品`,
    },
    footer: {
      rightsLines: [
        '透過 Skeb 委託的作品，其相關權利由繪師及原作權利人享有。',
      ],
      obscuredNames: '部分角色名稱經過遮掩，部分繪師姓名未公開。',
      noIndexing: '本站已設定為不讓搜尋引擎收錄。',
      notice:
        '透過 Skeb 委託的作品，其相關權利由繪師及原作權利人享有。部分角色名稱經過遮掩，部分繪師姓名未公開。本站已設定為不讓搜尋引擎收錄。',
    },
    listing: {
      toBeAnnounced: '尚無作品',
      sourceImageNotFound: '無法顯示預覽',
      designLink: '角色設定圖',
      wantThis: '想看這張',
      wantThisTitle: '我想看這張作品的完整版本',
      wantThisRecorded: '已記下',
      wantThisRecordedTitle: '已記下你想看這張作品。',
      anonymousCreator: '繪師未公開',
      copyrightNotice: '僅供預覽，請勿轉載。',
      emptySearch: '沒有符合條件的作品。',
      formatPartLabel: partNumber => `第 ${partNumber} 張`,
      formatWorkCount: count => `${count} 件作品`,
    },
    warning: {
      title: '年齡確認',
      srDescription: '請先確認年齡，再瀏覽插畫。',
      contentLine1: '本站僅限年滿 18 歲者瀏覽。',
      contentLine2: '未滿 18 歲者請離開本站。',
      barAriaLabel: '年齡確認',
      barMessage: '插畫僅限年滿 18 歲者瀏覽',
      noscriptMessage: '請啟用 JavaScript，才能確認年齡並瀏覽作品。',
      lockedPreviewAlt: '尚未確認年齡的作品預覽',
      confirmAge: '我已滿 18 歲',
    },
    controls: {
      index: '目錄',
      find: '搜尋',
      about: '關於本站',
      close: '關閉',
      clear: '清除',
      toggleTheme: '切換主題',
      spineCharacters: '角色',
      spineChronology: '年表',
      spineAriaLabel: '作品導覽',
      directoryAriaLabel: '作品目錄',
      orderAriaLabel: '瀏覽方式',
      openDirectoryAndSearch: '開啟作品目錄',
      tags: '標籤',
      search: '搜尋',
      browseKeywordsButton: '瀏覽標籤',
      backToTop: '回到頁首',
      byCharacter: '依角色',
      byDate: '依日期',
      closeNavigationMenu: '關閉導覽選單',
      openNavigationMenu: '開啟導覽選單',
      loadArchivedCharacters: '展開作品',
      archivedCharactersCollapsedTitle: '已封存角色',
      archivedCharactersCollapsedHint: '展開即可瀏覽這些作品。',
      archivedFolioTitle: '往日作品',
      archivedFolioExpand: '展開作品',
      archivedFolioCollapse: '收起作品',
      archivedFolioLoading: '正在載入作品…',
      activeCharacters: '目前收錄',
      archivedCharacters: '已封存',
      browseCharacters: '角色',
      browseArtists: '繪師',
      timelineTitle: '年表',
      noActiveCharacters: '目前沒有收錄角色。',
      noArchivedCharacters: '目前沒有已封存的角色。',
      formatArchivedCharacterCount: count => `${count} 位角色`,
      formatArchivedWorkCount: count => `${count} 件作品`,
      formatCollapsedArchivedSummary: (characterCount, commissionCount) =>
        `${characterCount} 位角色，共 ${commissionCount} 件作品`,
    },
  },
  'ja': {
    lang: 'ja',
    localeLabel: '日本語',
    localeShortLabel: '日',
    localeSwitcherLabel: '言語',
    meta: {
      title: 'Commission Index',
      description: 'これまでに依頼して描いていただいたイラストを集めました。18歳未満の方の閲覧、無断転載はご遠慮ください。',
    },
    description: {
      heading: 'Commission Index',
      verticalSeal: '委託索引',
      introductionTitle: 'このコレクションについて',
      previewTextBeforeRss:
        '当サイトではプレビューを掲載しています。作者が作品を公開している場合は、元の投稿へのリンクを添えています。更新情報は',
      previewTextAfterRss: 'で購読できます。',
      rssLinkLabel: 'RSS',
      supportIllustratorsText:
        'これまでに私が依頼して描いていただいたイラストを集めました。気になる作品がありましたら、作者のフォローや応援もしていただけるとうれしいです。',
      contactTextBeforeOdaibako: 'ご連絡は',
      odaibakoLinkLabel: 'お題箱',
      contactTextBetweenLinks: 'または',
      emailLinkLabel: 'メール',
      contactTextAfterEmail:
        'からどうぞ。作品の公開や配布に関するご要望にはお返事していません。',
    },
    update: {
      recentUpdates: '最近の更新',
      noActiveUpdatesFound: '新しい作品はまだありません。',
      lastUpdate: '最近の更新',
      formatTotalCommissions: count => `全${count}点`,
    },
    footer: {
      rightsLines: [
        'Skebで依頼した作品の権利は、作者および原作の権利者に帰属します。',
      ],
      obscuredNames: '一部のキャラクター名や作者名は伏せています。',
      noIndexing: '検索エンジンに登録されないよう設定しています。',
      notice:
        'Skebで依頼した作品の権利は、作者および原作の権利者に帰属します。一部のキャラクター名や作者名は伏せています。検索エンジンに登録されないよう設定しています。',
    },
    listing: {
      toBeAnnounced: '作品はまだありません',
      sourceImageNotFound: 'プレビューを表示できません',
      designLink: '設定画',
      wantThis: '見たい',
      wantThisTitle: 'この作品の全体を見たい',
      wantThisRecorded: '記録済み',
      wantThisRecordedTitle: '「見たい」を記録しました。',
      anonymousCreator: '作者名非公開',
      copyrightNotice: 'プレビューのみ掲載しています。無断転載はご遠慮ください。',
      emptySearch: '該当する作品はありません。',
      formatPartLabel: partNumber => `その${partNumber}`,
      formatWorkCount: count => `${count}点`,
    },
    warning: {
      title: '年齢確認',
      srDescription: 'イラストの閲覧には年齢確認が必要です。',
      contentLine1: '18歳以上の方のみご覧いただけます。',
      contentLine2: '18歳未満の方は閲覧をご遠慮ください。',
      barAriaLabel: '年齢確認',
      barMessage: '閲覧は18歳以上の方のみ',
      noscriptMessage: '年齢確認と作品の閲覧にはJavaScriptを有効にしてください。',
      lockedPreviewAlt: '年齢確認前のプレビュー',
      confirmAge: '18歳以上です',
    },
    controls: {
      index: '目次',
      find: '探す',
      about: 'このサイト',
      close: '閉じる',
      clear: 'クリア',
      toggleTheme: 'テーマを切り替え',
      spineCharacters: 'キャラクター',
      spineChronology: '年表',
      spineAriaLabel: '作品のナビゲーション',
      directoryAriaLabel: '作品目次',
      orderAriaLabel: '作品の表示方法',
      openDirectoryAndSearch: '目次を開く',
      tags: 'タグ',
      search: '探す',
      browseKeywordsButton: 'タグ一覧',
      backToTop: 'ページ上部へ戻る',
      byCharacter: 'キャラクター別',
      byDate: '日付順',
      closeNavigationMenu: 'ナビゲーションメニューを閉じる',
      openNavigationMenu: 'ナビゲーションメニューを開く',
      loadArchivedCharacters: '作品をひらく',
      archivedCharactersCollapsedTitle: 'アーカイブ',
      archivedCharactersCollapsedHint: '開くと作品をご覧いただけます。',
      archivedFolioTitle: 'これまでの作品',
      archivedFolioExpand: '作品をひらく',
      archivedFolioCollapse: '作品をとじる',
      archivedFolioLoading: '作品を読み込み中…',
      activeCharacters: '現在のキャラクター',
      archivedCharacters: 'アーカイブ',
      browseCharacters: 'キャラクター',
      browseArtists: '作者',
      timelineTitle: '年表',
      noActiveCharacters: '表示できるキャラクターはありません。',
      noArchivedCharacters: 'アーカイブに作品はありません。',
      formatArchivedCharacterCount: count => `${count}人`,
      formatArchivedWorkCount: count => `${count}点`,
      formatCollapsedArchivedSummary: (characterCount, commissionCount) =>
        `${characterCount}人、全${commissionCount}点`,
    },
  },
}

export const normalizeHomeLocale: (locale?: string | null) => HomeLocale = normalizeWebLocale

export function getHomeLocaleMessages(locale?: string | null) {
  return HOME_LOCALE_MESSAGES[normalizeHomeLocale(locale)]
}

export function getHomePageTitle(
  messages: HomeLocaleMessages,
  viewMode: 'character' | 'timeline',
): string {
  return viewMode === 'timeline'
    ? `${messages.controls.timelineTitle} | ${messages.meta.title}`
    : messages.meta.title
}

export const HOME_LOCALE_SWITCH_ITEMS = WEB_LOCALES.map(locale => ({
  locale,
  label: HOME_LOCALE_MESSAGES[locale].localeLabel,
  shortLabel: HOME_LOCALE_MESSAGES[locale].localeShortLabel,
}))
