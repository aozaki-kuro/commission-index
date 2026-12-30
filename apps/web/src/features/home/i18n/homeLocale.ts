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
      description: 'The collection of commissioned NSFW illustrations / Do Not Repost',
    },
    description: {
      heading: 'Commission Index',
      verticalSeal: '委託索引',
      introductionTitle: 'Introduction',
      previewTextBeforeRss:
        'Preview images are shown together with links to the original posts on platforms such as Twitter, Pixiv, or Fantia when available. Clicking the link will open the original post where the full image can be viewed. You may also subscribe to updates via ',
      previewTextAfterRss: '.',
      rssLinkLabel: 'RSS',
      supportIllustratorsText:
        'I am not an illustrator but someone who frequently commissions artworks. If you appreciate the illustrations, please consider following and supporting the illustrators.',
      contactTextBeforeOdaibako:
        'If any illustrators or readers wish to get in touch, feel free to reach out via ',
      odaibakoLinkLabel: 'odaibako',
      contactTextBetweenLinks: ' or ',
      emailLinkLabel: 'email',
      contactTextAfterEmail:
        '. Requests regarding the release or distribution of the illustrations will not receive a response.',
    },
    update: {
      recentUpdates: 'Recent updates',
      noActiveUpdatesFound: 'No recent commissions',
      lastUpdate: 'Recent updates',
      formatTotalCommissions: count => `${count} ${count === 1
        ? 'commission'
        : 'commissions'}`,
    },
    footer: {
      rightsLines: [
        'The copyright of all art works commissioned on Skeb belongs to the artist and the proper copyright holders.',
      ],
      obscuredNames: 'Some character names are obscured due to platform rules.',
      noIndexing: 'This site has restricted search engines from indexing.',
    },
    listing: {
      toBeAnnounced: 'To be announced ...',
      sourceImageNotFound: 'Source image not found',
      designLink: 'Design',
      wantThis: 'Want this',
      wantThisTitle: 'Record interest in this unpublished commission',
      wantThisRecorded: 'Recorded',
      wantThisRecordedTitle: 'Already recorded',
      anonymousCreator: 'Anon',
      copyrightNotice: 'Preview only. Please do not repost; visit the artist’s original post.',
      emptySearch: 'No works match this query.',
      formatPartLabel: partNumber => `Part ${partNumber}`,
      formatWorkCount: count => `${count} ${count === 1
        ? 'work'
        : 'works'}`,
    },
    warning: {
      title: '[ Warning ]',
      srDescription: 'Age confirmation required before viewing the full content.',
      contentLine1: 'You must be 18 or older to view this site.',
      contentLine2: 'If you are under 18, please leave now.',
      barAriaLabel: 'Age confirmation',
      barMessage: '18+ artwork. Confirm your age to view.',
      noscriptMessage: 'Enable JavaScript to confirm your age and view the artwork.',
      lockedPreviewAlt: 'Age-restricted preview',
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
      spineAriaLabel: 'Exhibition spine',
      directoryAriaLabel: 'Exhibition directory',
      orderAriaLabel: 'Order',
      openDirectoryAndSearch: 'Open index',
      tags: 'Tags',
      search: 'Find',
      browseKeywordsButton: 'Browse keywords',
      backToTop: 'Back to top',
      byCharacter: 'By character',
      byDate: 'By date',
      closeNavigationMenu: 'Close navigation menu',
      openNavigationMenu: 'Open navigation menu',
      loadArchivedCharacters: 'Show works',
      archivedCharactersCollapsedTitle: 'Archived characters stay folded by default',
      archivedCharactersCollapsedHint: 'Expand only when you want to browse the older entries.',
      archivedFolioTitle: 'Earlier works',
      archivedFolioExpand: 'Load works',
      archivedFolioCollapse: 'Hide works',
      archivedFolioLoading: 'Loading works…',
      activeCharacters: 'Active',
      archivedCharacters: 'Archived',
      browseCharacters: 'Characters',
      browseArtists: 'Artists',
      timelineTitle: 'Chronology',
      noActiveCharacters: 'No active characters.',
      noArchivedCharacters: 'No archived characters.',
      formatArchivedCharacterCount: count => `${count} ${count === 1
        ? 'character'
        : 'characters'}`,
      formatArchivedWorkCount: count => `${count} ${count === 1
        ? 'work'
        : 'works'}`,
      formatCollapsedArchivedSummary: (characterCount, commissionCount) =>
        `${characterCount} archived character${characterCount === 1
          ? ''
          : 's'} / ${commissionCount} commission${commissionCount === 1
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
      description: '委託繪製的 NSFW 插畫收藏／請勿轉載',
    },
    description: {
      // Avoid duplicating `委託索引` beside the vertical seal on the right.
      heading: 'Commission Index',
      verticalSeal: '委託索引',
      introductionTitle: '介紹',
      previewTextBeforeRss:
        '預覽圖片會與其原始發布平台的連結一同顯示，例如 Twitter、Pixiv 或 Fantia（若有）。點擊連結即可前往原始貼文查看完整圖片。網站更新亦可透過 ',
      previewTextAfterRss: ' 訂閱。',
      rssLinkLabel: 'RSS',
      supportIllustratorsText:
        '我並非插畫師，而是經常委託創作的人。如果你喜歡這些作品，歡迎關注並支持各位插畫師。',
      contactTextBeforeOdaibako: '若插畫師或讀者希望聯絡，歡迎透過 ',
      odaibakoLinkLabel: 'odaibako',
      contactTextBetweenLinks: ' 或 ',
      emailLinkLabel: '電子郵件',
      contactTextAfterEmail: '與我聯繫。關於插畫公開或再分發的相關請求恕不回應。',
    },
    update: {
      recentUpdates: '近期更新',
      noActiveUpdatesFound: '近期沒有新的委託',
      lastUpdate: '近期更新',
      formatTotalCommissions: count => `共 ${count} 筆委託`,
    },
    footer: {
      rightsLines: [
        '依據服務條款，透過 Skeb 委託的作品之所有權利歸屬於創作者與原作權利方。',
      ],
      obscuredNames: '部分角色名稱因平台規定而遮蔽。',
      noIndexing: '本站已限制搜尋引擎索引。',
    },
    listing: {
      toBeAnnounced: '待公開 ...',
      sourceImageNotFound: '找不到原始圖片',
      designLink: '設計稿',
      wantThis: '想看這張',
      wantThisTitle: '記錄你對此未公開委託的興趣',
      wantThisRecorded: '已記錄',
      wantThisRecordedTitle: '已記錄過',
      anonymousCreator: '匿名',
      copyrightNotice: '僅供預覽，請勿轉載；請前往繪師原始貼文支持。',
      emptySearch: '找不到符合條件的作品。',
      formatPartLabel: partNumber => `第 ${partNumber} 部分`,
      formatWorkCount: count => `${count} 筆結果`,
    },
    warning: {
      title: '[ 警告 ]',
      srDescription: '查看完整內容前需要年齡確認。',
      contentLine1: '你必須年滿 18 歲才能瀏覽內容。',
      contentLine2: '若未滿 18 歲，請立即離開。',
      barAriaLabel: '年齡確認',
      barMessage: '含 18+ 插畫，請確認已滿 18 歲後瀏覽。',
      noscriptMessage: '請啟用 JavaScript 以確認年齡並顯示作品預覽。',
      lockedPreviewAlt: '年齡限制預覽',
      confirmAge: '我已滿 18 歲',
    },
    controls: {
      index: '目錄',
      find: '搜尋',
      about: '關於',
      close: '關閉',
      clear: '清除',
      toggleTheme: '切換主題',
      spineCharacters: '角色',
      spineChronology: '年表',
      spineAriaLabel: '展覽書脊導覽',
      directoryAriaLabel: '展覽目錄',
      orderAriaLabel: '排序方式',
      openDirectoryAndSearch: '開啟目錄',
      tags: '標籤',
      search: '搜尋',
      browseKeywordsButton: '瀏覽關鍵字',
      backToTop: '回到頂部',
      byCharacter: '依角色',
      byDate: '依日期',
      closeNavigationMenu: '關閉導覽選單',
      openNavigationMenu: '開啟導覽選單',
      loadArchivedCharacters: '展開作品',
      archivedCharactersCollapsedTitle: '停更角色預設會先收起',
      archivedCharactersCollapsedHint: '想查看較舊的委託時，再展開即可。',
      archivedFolioTitle: '往日作品',
      archivedFolioExpand: '展開作品',
      archivedFolioCollapse: '收起作品',
      archivedFolioLoading: '正在載入作品…',
      activeCharacters: '活躍角色',
      archivedCharacters: '停更角色',
      browseCharacters: '角色',
      browseArtists: '繪師',
      timelineTitle: '年表',
      noActiveCharacters: '目前沒有活躍角色。',
      noArchivedCharacters: '目前沒有停更角色。',
      formatArchivedCharacterCount: count => `${count} 位角色`,
      formatArchivedWorkCount: count => `${count} 件作品`,
      formatCollapsedArchivedSummary: (characterCount, commissionCount) =>
        `${characterCount} 位停更角色 / ${commissionCount} 筆委託`,
    },
  },
  'ja': {
    lang: 'ja',
    localeLabel: '日本語',
    localeShortLabel: '日',
    localeSwitcherLabel: '言語',
    meta: {
      title: 'コミッション一覧',
      description: '依頼して描いていただいた NSFW イラストのコレクション／無断転載禁止',
    },
    description: {
      heading: 'コミッション一覧',
      verticalSeal: '委託索引',
      introductionTitle: '紹介',
      previewTextBeforeRss:
        'プレビュー画像には、可能な場合、Twitter、Pixiv、Fantia など各プラットフォームの元投稿へのリンクが併せて表示されています。リンクをクリックすると、元の投稿でフルサイズの画像を閲覧できます。更新情報は ',
      previewTextAfterRss: ' から購読することも可能です。',
      rssLinkLabel: 'RSS',
      supportIllustratorsText:
        '私はイラストレーターではなく、主にイラストを依頼している立場の者です。作品を気に入っていただけましたら、ぜひイラストレーターのフォローや支援をご検討ください。',
      contactTextBeforeOdaibako: 'イラストレーターの方、または読者の方でご連絡がある場合は、',
      odaibakoLinkLabel: 'odaibako',
      contactTextBetweenLinks: ' または ',
      emailLinkLabel: 'メール',
      contactTextAfterEmail:
        'からお気軽にご連絡ください。なお、イラストの公開や配布に関するご要望には対応いたしかねます。',
    },
    update: {
      recentUpdates: '最近の更新',
      noActiveUpdatesFound: '最近のコミッションはありません',
      lastUpdate: '最近の更新',
      formatTotalCommissions: count => `全 ${count} 件`,
    },
    footer: {
      rightsLines: [
        '利用規約により、Skeb で依頼された作品のすべての権利はクリエイターおよび版権元に帰属します。',
      ],
      obscuredNames: '一部のキャラクター名はプラットフォームの規約により伏せています。',
      noIndexing: 'このサイトは検索エンジンによるインデックスを制限しています。',
    },
    listing: {
      toBeAnnounced: '公開予定 ...',
      sourceImageNotFound: '元画像が見つかりません',
      designLink: 'デザイン',
      wantThis: '見たい',
      wantThisTitle: '未公開コミッションへの関心を記録する',
      wantThisRecorded: '記録済み',
      wantThisRecordedTitle: '記録済みです',
      anonymousCreator: '匿名',
      copyrightNotice: '無断転載禁止。フルサイズは作者の元投稿をご覧ください。',
      emptySearch: '一致する作品がありません。',
      formatPartLabel: partNumber => `パート ${partNumber}`,
      formatWorkCount: count => `${count} 件`,
    },
    warning: {
      title: '[ 警告 ]',
      srDescription: '閲覧前に年齢確認が必要です。',
      contentLine1: '閲覧には 18 歳以上である必要があります。',
      contentLine2: '18 歳未満の方は今すぐ退出してください。',
      barAriaLabel: '年齢確認',
      barMessage: '18歳未満閲覧禁止。年齢確認後に表示されます。',
      noscriptMessage: '年齢確認を行い作品を表示するには JavaScript を有効にしてください。',
      lockedPreviewAlt: '年齢制限プレビュー',
      confirmAge: '18歳以上です',
    },
    controls: {
      index: '目録',
      find: '探す',
      about: '案内',
      close: '閉じる',
      clear: 'クリア',
      toggleTheme: 'テーマを切り替え',
      spineCharacters: '目次',
      spineChronology: '年表',
      spineAriaLabel: '展示背表紙ナビゲーション',
      directoryAriaLabel: '展示目録',
      orderAriaLabel: '並び順',
      openDirectoryAndSearch: '目録を開く',
      tags: 'タグ',
      search: '探す',
      browseKeywordsButton: 'キーワード一覧',
      backToTop: '先頭へ戻る',
      byCharacter: 'キャラ別',
      byDate: '日付順',
      closeNavigationMenu: 'ナビゲーションメニューを閉じる',
      openNavigationMenu: 'ナビゲーションメニューを開く',
      loadArchivedCharacters: '作品をひらく',
      archivedCharactersCollapsedTitle: 'アーカイブのキャラクターは初期状態で折りたたみ表示です',
      archivedCharactersCollapsedHint: '過去のコミッションを見たいときだけ展開できます。',
      archivedFolioTitle: 'これまでの作品',
      archivedFolioExpand: '作品をひらく',
      archivedFolioCollapse: '作品をとじる',
      archivedFolioLoading: '作品を読み込み中…',
      activeCharacters: '公開中',
      archivedCharacters: 'アーカイブ',
      browseCharacters: 'キャラクター',
      browseArtists: '作者',
      timelineTitle: '年表',
      noActiveCharacters: '活動中のキャラクターはありません。',
      noArchivedCharacters: 'アーカイブのキャラクターはありません。',
      formatArchivedCharacterCount: count => `${count}人`,
      formatArchivedWorkCount: count => `${count}作品`,
      formatCollapsedArchivedSummary: (characterCount, commissionCount) =>
        `停止中キャラクター ${characterCount} 人 / コミッション ${commissionCount} 件`,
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
