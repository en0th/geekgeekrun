import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryGeneratedColumn } = typeorm

@Entity('ai_job_match_record')
export class AiJobMatchRecord {
  @PrimaryGeneratedColumn()
  id!: number

  @Column({ type: 'varchar' })
  encryptJobId!: string

  @Column({ type: 'integer', nullable: true })
  runRecordId?: number | null

  @Column({ type: 'varchar' })
  stage!: string

  @Column({ type: 'varchar' })
  status!: string

  @Column({ type: 'integer' })
  matchScore!: number

  @Column({ type: 'text' })
  explain!: string

  @Column({ type: 'text' })
  reason!: string

  @Column({ type: 'text', nullable: true })
  thinkingContent?: string | null

  @Column({ type: 'varchar', nullable: true })
  model?: string | null

  @Column({ type: 'datetime' })
  createdAt!: Date
}
