export interface TikTokStats {
  followers: number;
  following: number;
  likes: number;
  videoCount?: number;
  avatar?: string;
  nickname?: string;
}

export interface InstagramStats {
  followers: number;
  following: number;
  avatar?: string;
  name?: string;
}

export interface SocialConfig {
  usernames: {
    tiktok: string;
    instagram: string;
  };
  tiktok: TikTokStats;
  instagram: InstagramStats;
}

export const socialConfig: SocialConfig = {
  usernames: {
    tiktok: 'fiqtor',
    instagram: 'fiqtorr',
  },
  tiktok: {
    followers: 1982,
    following: 29,
    likes: 136800,
    videoCount: 44,
    avatar: '/img/tiktok-avatar.webp',
    nickname: 'fiqtor dev',
  },
  instagram: {
    followers: 742,
    following: 579,
    avatar: '',
    name: 'fiqtor 胡伟明',
  },
};

export default socialConfig;


