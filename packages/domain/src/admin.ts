import type { CreatorAliasRow, KeywordAliasRow } from './aliases'
import type { CharacterStatus } from './content'

export interface CharacterRow {
  id: number
  name: string
  nameJa: string | null
  nameZhTw: string | null
  searchAliases: string[]
  status: CharacterStatus
  sortOrder: number
  commissionCount: number
}

export type CharacterAliasRow = CharacterRow

export interface CommissionRow {
  id: number
  publicId: string
  characterId: number
  characterName: string
  commissionDate: string | null
  creatorName: string | null
  workGroupId: string | null
  partNumber: number | null
  fileName: string
  links: string[]
  design?: string | null
  description?: string | null
  keyword?: string | null
  hidden: boolean
  sourceImageHash?: string | null
}

export interface AdminCommissionSearchRow {
  id: number
  publicId: string
  characterId: number
  characterName: string
  commissionDate: string | null
  creatorName: string | null
  workGroupId: string | null
  partNumber: number | null
  fileName: string
  links: string
  design?: string | null
  description?: string | null
  keyword?: string | null
  hidden: boolean
  sourceImageHash?: string | null
}

export interface HomeOpeningPlateAdminData {
  commissionId: number | null
  commissionIds?: number[]
  updatedAt: string | null
}

export interface AdminBootstrapData {
  characters: CharacterRow[]
  creatorAliases: CreatorAliasRow[]
  commissionSearchRows: AdminCommissionSearchRow[]
  homeOpeningPlate?: HomeOpeningPlateAdminData
}

export interface HomeSuggestionAdminData {
  featuredKeywords: string[]
  keywordOptions: string[]
}

export interface AdminAliasesData {
  characterAliases: CharacterAliasRow[]
  creatorAliases: CreatorAliasRow[]
  keywordAliases: KeywordAliasRow[]
}
