import type { AdminSectionKey } from '../app/sections'
import { IconArrowUpRight, IconHome, IconListDetails, IconSearch, IconTags } from '@tabler/icons-react'
import { useSyncExternalStore } from 'react'
import { adminSections } from '../app/sections'
import { getLiveBuildInfo, getServerLiveBuildInfo, subscribeToLiveBuildInfo } from '../lib/liveBuildInfo'
import { AdminInternalLink } from './AdminInternalLink'

const icons = {
  overview: IconHome,
  edit: IconListDetails,
  aliases: IconTags,
  suggestion: IconSearch,
}

const focusOutlineClass
  = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400'

function LiveBuildVersion() {
  const info = useSyncExternalStore(subscribeToLiveBuildInfo, getLiveBuildInfo, getServerLiveBuildInfo)
  if (!info)
    return null

  return (
    <p className="mt-2 px-3 text-2xs/4 tabular-nums text-gray-500 dark:text-gray-400" title={`Revision ${info.dataRevision}\nBuilt ${info.builtAt}`}>
      Live
      {' '}
      {info.dataRevision.slice(0, 7)}
      {' · '}
      {new Date(info.builtAt).toLocaleString()}
    </p>
  )
}

interface AdminSectionNavProps {
  current: AdminSectionKey
  onNavigate: (path: string) => void
  publicSiteUrl: string
}

export function AdminSectionNav({ current, onNavigate, publicSiteUrl }: AdminSectionNavProps) {
  return (
    <nav
      aria-label="Admin sections"
      className="admin-navigation border-b border-gray-200 px-4 pt-5 pb-3 sm:px-8 lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-52 lg:flex-col lg:overflow-y-auto lg:border-r lg:border-b-0 lg:px-5 lg:pt-8 lg:pb-6 dark:border-gray-800"
    >
      <div className="mb-5 flex shrink-0 flex-wrap items-center justify-between gap-3 lg:mb-8">
        <div>
          <p className="flex items-center gap-2 text-base font-semibold tracking-tight text-gray-900 dark:text-gray-100">
            <img src="/favicon.svg" alt="" width={16} height={16} className="size-4 shrink-0" />
            Commission Index
          </p>
          <p className="mt-0.5 pl-6 text-caption text-gray-500 dark:text-gray-400">Private collection</p>
        </div>
        <a
          href={publicSiteUrl}
          className={`inline-flex min-h-9 pointer-coarse:min-h-11 items-center gap-1 rounded-md text-caption text-gray-600 no-underline ${focusOutlineClass} lg:hidden dark:text-gray-400`}
        >
          Public Site
          <IconArrowUpRight className="size-3.5" stroke={1.8} aria-hidden="true" />
        </a>
      </div>
      <div className="grid shrink-0 grid-cols-4 gap-1 lg:flex lg:flex-col lg:gap-1">
        {adminSections.map((item) => {
          const Icon = icons[item.key]
          const content = (
            <>
              <Icon className="size-[18px] shrink-0" stroke={1.8} aria-hidden="true" />
              <span className="text-center leading-tight lg:text-left">{item.label}</span>
            </>
          )
          return (
            item.key === current
              ? (
                  <span
                    key={item.key}
                    aria-current="page"
                    className="flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg bg-gray-900/6 px-1 text-2xs font-semibold text-gray-950 sm:text-xs lg:min-h-9 pointer-coarse:lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-sm dark:bg-white/10 dark:text-gray-100"
                  >
                    {content}
                  </span>
                )
              : (
                  <AdminInternalLink
                    key={item.key}
                    href={item.path}
                    onNavigate={onNavigate}
                    className={`flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1 text-2xs font-normal text-gray-600 no-underline transition-colors hover:bg-gray-900/5 hover:text-gray-950 hover:opacity-100 ${focusOutlineClass} sm:text-xs lg:min-h-9 pointer-coarse:lg:min-h-11 lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-sm dark:text-gray-400 dark:hover:bg-white/8 dark:hover:text-gray-100`}
                  >
                    {content}
                  </AdminInternalLink>
                )
          )
        })}
      </div>

      <div className="mt-auto hidden shrink-0 border-t border-gray-200 pt-5 lg:block dark:border-gray-800">
        <LiveBuildVersion />
        <a
          href={publicSiteUrl}
          className={`flex min-h-9 pointer-coarse:min-h-11 items-center justify-between rounded-md px-3 text-sm text-gray-600 no-underline ${focusOutlineClass} dark:text-gray-400`}
        >
          Public Site
          <IconArrowUpRight className="size-4" stroke={1.8} aria-hidden="true" />
        </a>
      </div>
    </nav>
  )
}
