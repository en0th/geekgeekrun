import * as typeorm from 'typeorm'
const { Entity, Column, PrimaryColumn } = typeorm

@Entity('filter_condition_snapshot')
export class FilterConditionSnapshot {
  @PrimaryColumn({ type: 'varchar' })
  id!: string

  @Column({ type: 'text' })
  content!: string

  @Column({ type: 'datetime' })
  createdAt!: Date
}
