import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * How many regular (non-special) episodes of a series have aired, kept so
 * "fully watched" can be decided without asking TMDB on every page load.
 */
@Entity()
class SeriesEpisodeCount {
  @PrimaryColumn({ type: 'int' })
  public tmdbId: number;

  @Column({ type: 'int' })
  public airedEpisodes: number;

  @Column({ type: 'datetime' })
  public checkedAt: Date;

  constructor(init?: Partial<SeriesEpisodeCount>) {
    Object.assign(this, init);
  }
}

export default SeriesEpisodeCount;
