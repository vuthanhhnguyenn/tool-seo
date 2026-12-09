export type VolumeStore = {
  read(
    keyword: string,
  ): Promise<{ volume: number | null; fetchedAt: string } | undefined>;
  write(
    keyword: string,
    entry: { volume: number | null; fetchedAt: string },
  ): Promise<void>;
};
