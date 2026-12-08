/**
 * Edge Function: mcp — ManuTech come server MCP (v5.43)
 *
 * Claude (claude.ai, app desktop, Claude Code) e gli altri client MCP si
 * collegano a https://<progetto>.supabase.co/functions/v1/mcp. Al primo
 * collegamento il client fa il giro OAuth 2.1 con Supabase Auth: l'utente
 * entra con le sue credenziali ManuTech e autorizza dalla pagina
 * /oauth/consent dell'app. Da lì ogni chiamata porta il suo token e gira
 * con le sue RLS: vede e modifica esattamente quello che vede e modifica
 * dall'app.
 *
 * - `withOAuthProtectedResource()` risponde alla scoperta OAuth (RFC 9728)
 *   e aggiunge `WWW-Authenticate` ai 401: è così che il client trova il
 *   server di autorizzazione.
 * - `withSupabase({ auth: 'user' })` verifica il JWT (chiavi asimmetriche
 *   del progetto, JWKS) e dà il client Supabase dell'utente.
 * - Un McpServer nuovo per richiesta: la funzione è senza stato
 *   (Streamable HTTP in forma semplice, niente stream aperti dal server).
 *
 * config.toml: verify_jwt = false, perché la richiesta di scoperta arriva
 * senza token e il controllo lo fa `withSupabase`.
 *
 * Gli strumenti sono in server.ts; le funzioni pure in lib.ts.
 */

import { pipeline } from 'npm:@supabase/middleware@1.0.0'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1.10.0'
import { createMcpHandler } from 'npm:@modelcontextprotocol/server@2.4.0'
import { buildServer, loadProfile } from './server.ts'

Deno.serve(
  pipeline(
    [withOAuthProtectedResource(), withSupabase({ auth: 'user' })],
    async (req, { supabase }) => {
      let profile
      try {
        profile = await loadProfile(supabase)
      } catch (e) {
        // Token valido ma account non abilitato (invito non accettato,
        // sospeso): 403 con il motivo, non un 500.
        return Response.json(
          { error: 'forbidden', message: (e as Error).message },
          { status: 403 },
        )
      }
      const handler = createMcpHandler(
        () => buildServer(supabase, profile),
        { onerror: (error) => console.error('[mcp] request failed', error) },
      )
      return handler.fetch(req)
    },
  ),
)
