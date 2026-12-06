export type VolumeAnswer = {
  volumes: Map<string, number | null>;
  cost: number;
};

export type VolumeSource = {
  volumes(keywords: string[]): Promise<VolumeAnswer>;
};

export type IdeasAnswer = {
  ideas: { keyword: string; volume: number | null }[];
  cost: number;
};

export type IdeasSource = {
  ideas(seeds: string[]): Promise<IdeasAnswer>;
};

export type VolumeStore = {
  read(
    keyword: string,
  ): Promise<{ volume: number | null; fetchedAt: string } | undefined>;
  write(
    keyword: string,
    entry: { volume: number | null; fetchedAt: string },
  ): Promise<void>;
};
