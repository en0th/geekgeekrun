import * as typeorm from 'typeorm'
const { Entity, PrimaryColumn, Column } = typeorm

@Entity('llm_model')
export class LlmModel {
  @PrimaryColumn()
  modelHashId: string

  @Column()
  providerCompleteApiUrl: string

  @Column()
  model: string

  @Column({ nullable: true })
  providerApiSecret: string | null

  @Column({ nullable: true })
  friendlyName: string | null
}
