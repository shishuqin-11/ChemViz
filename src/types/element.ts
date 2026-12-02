export interface ElementIon {
  symbol: string
  charge: number
  label: string
  shells: number[]
  note: string
}

export interface ElementSeed {
  atomicNumber: number
  symbol: string
  name: string
  englishName: string
  atomicMass: number
  atomicMassBasis: 'standard' | 'mass-number'
  period: number
  group: number | null
  block: 's' | 'p' | 'd' | 'f'
  family: string
  metal: boolean
  state: 's' | 'l' | 'g'
  stateBasis: 'standard' | 'predicted'
  color: string
  modelColor: string
  appearance: string
  description: string
  electronConfiguration: string
  electronConfigurationSemantic: string
  shells: number[]
  commonIons: ElementIon[]
  valenceNote: string
  dataStatus: 'established' | 'predicted'
  source: string
}
