import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * A slim copy of one play from Tracearr. Tracearr's API cannot be asked
 * about a single title or user, so plays are copied here and queried locally.
 */
@Entity()
class WatchHistory {
  @PrimaryGeneratedColumn()
  public id: number;

  @Column({ type: 'varchar', unique: true })
  public tracearrId: string;

  /** Plex username as Tracearr reports it, lowercased */
  @Column({ type: 'varchar' })
  @Index()
  public username: string;

  /** Overseerr media row this play belongs to; null until it is matched */
  @Column({ type: 'int', nullable: true })
  @Index()
  public mediaId?: number | null;

  @Column({ type: 'boolean', default: false })
  public is4k: boolean;

  /** 'movie' or 'episode' */
  @Column({ type: 'varchar' })
  public mediaType: string;

  /** Movie title, or the series title for an episode */
  @Column({ type: 'varchar', nullable: true })
  public title?: string | null;

  @Column({ type: 'int', nullable: true })
  public year?: number | null;

  @Column({ type: 'int', nullable: true })
  public seasonNumber?: number | null;

  @Column({ type: 'int', nullable: true })
  public episodeNumber?: number | null;

  /** Plex ID taken from the play's artwork path */
  @Column({ type: 'varchar', nullable: true })
  public ratingKey?: string | null;

  @Column({ type: 'boolean', default: false })
  public watched: boolean;

  @Column({ type: 'datetime' })
  @Index()
  public startedAt: Date;

  constructor(init?: Partial<WatchHistory>) {
    Object.assign(this, init);
  }
}

export default WatchHistory;
