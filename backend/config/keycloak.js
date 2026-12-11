// Keycloak settings shared by the auth middleware and the Swagger docs.
// Defaults match the local docker-compose Keycloak.
export const keycloakUrl = process.env.KEYCLOAK_URL ?? "http://localhost:8080";
export const keycloakRealm = process.env.KEYCLOAK_REALM ?? "ai-test-case-generator";
export const keycloakClientId =
  process.env.KEYCLOAK_CLIENT_ID ?? "ai-test-case-frontend";

export const keycloakIssuer = `${keycloakUrl}/realms/${keycloakRealm}`;

// Where the backend itself fetches Keycloak's signing keys. On the server (deploy/)
// Keycloak is reachable inside Docker at http://keycloak:8080/auth, so the backend
// doesn't have to go out to the internet and back in through its own public address.
const keycloakInternalUrl = process.env.KEYCLOAK_INTERNAL_URL ?? keycloakUrl;
export const keycloakJwksUrl = `${keycloakInternalUrl}/realms/${keycloakRealm}/protocol/openid-connect/certs`;
