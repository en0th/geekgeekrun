import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryColumn } = typeorm

@Entity('ai_filter_verification_cache')
export class AiFilterVerificationCache {
  @PrimaryColumn({ type: 'varchar' })
  cacheKey!: string

  @Column({ type: 'varchar' })
  stage!: string

  @Column({ type: 'varchar' })
  promptHash!: string

  @Column({ type: 'varchar' })
  model!: string

  @Column({ type: 'varchar' })
  encryptJobId!: string

  @Column({ type: 'varchar' })
  jobHash!: string

  @Column({ type: 'text' })
  decisionJson!: string

  @Column({ type: 'datetime' })
  createdAt!: Date

  @Column({ type: 'datetime' })
  lastAccessedAt!: Date
}
