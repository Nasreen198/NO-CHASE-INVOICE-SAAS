// Local design preview only.
const me = { user: { id: "u1", email: "sam.rivera@example.com", name: "Sam Rivera" }, membership: { role: "admin" as const }, business: { id: "b1", name: "Orbit Digital (demo)", time_zone: "UTC", home_currency: "USD" } };
export const useAuth = () => ({ session: {}, me, loading: false, error: null, refreshMe: async () => {}, signOut: async () => {} });
