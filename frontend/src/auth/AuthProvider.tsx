import keycloak from "./keycloak";
import { AuthContext } from "./AuthContext";

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // keycloak.init() finishes before the app renders (see main.tsx),
  // and login/logout redirect the whole page, so this value is always current.
  const isAuthenticated = keycloak.authenticated ?? false;

  const login = () => {
    // After login, land on the Workspace. A deeper link (e.g. a shared
    // requirement URL) is kept, so the user comes back to that page.
    const landsOnHome = window.location.pathname === "/";
    keycloak.login(
      landsOnHome
        ? { redirectUri: `${window.location.origin}/workspace` }
        : undefined
    );
  };

  const logout = () => {
    keycloak.logout();
  };

  const username = keycloak.tokenParsed?.preferred_username;
  const displayName = keycloak.tokenParsed?.name ?? username;
  const email = keycloak.tokenParsed?.email;

  return (
    <AuthContext.Provider
      value={{
        isAuthenticated,
        username,
        displayName,
        email,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
