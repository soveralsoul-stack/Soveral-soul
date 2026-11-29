/** Redireciona para o login/autorização do Instagram. */
const { authUrl, scopesFor } = require("../../oauth");
const { DEMO_CLIENT } = require("../../demo-auth");
module.exports = async (req, res) => {
  if (!process.env.INSTAGRAM_APP_ID) {
    res.setHeader("content-type", "text/html; charset=utf-8");
    return res.status(500).end("<p>Falta configurar INSTAGRAM_APP_ID na Vercel.</p>");
  }
  const state = (req.query && req.query.client) || "";
  // ?escopo=comentarios pede a permissão de comentários além das de sempre. Nunca na demo.
  const escopo = state === DEMO_CLIENT ? "" : (req.query && req.query.escopo) || "";
  res.writeHead(302, { Location: authUrl(req, state, scopesFor(escopo)) });
  res.end();
};
