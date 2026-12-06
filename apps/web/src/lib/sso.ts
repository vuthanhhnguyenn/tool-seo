export interface IdentityProvider {
  readonly name: string;
  authenticate(request: Request): Promise<{ email: string } | null>;
}

export const passwordIdentityProvider: IdentityProvider = {
  name: "password",
  async authenticate() {
    return null;
  },
};
