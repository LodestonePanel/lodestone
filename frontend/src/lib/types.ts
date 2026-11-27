export type User = {
  id: number;
  email: string;
  username: string;
};

export type AuthResponse = {
  user: User;
};
