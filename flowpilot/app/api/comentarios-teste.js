/**
 * TESTE: o app consegue LER os comentários dos posts por consulta, sem webhook?
 * (O webhook de comentários exige Acesso Avançado; esta rota mede o que o acesso
 * atual já entrega.)
 *
 *   /api/comentarios-teste?key=SEU_SECRET&client=<cliente conectado com ?escopo=comentarios>
 *
 * Só leitura: compara o comments_count de cada post com o que a API devolve.
 * Com &responder=<id do comentário> envia UMA resposta privada de teste a quem
 * comentou (uma por comentário; a Meta também limita assim).
 */
const { resolveClient, defaultClientId, resolveToken, authOk, kvGet, markOnce } = require("../lib");

const curto = (s, n) => (s && s.length > n ? `${s.slice(0, n)}...` : s || "");

module.exports = async (req, res) => {
  const q = req.query || {};
  if (!authOk(req)) return res.status(401).json({ error: "unauthorized" });

  const clientId = q.client || defaultClientId();
  const client = await resolveClient(clientId);
  if (!client) return res.status(404).json({ error: `cliente "${clientId}" não encontrado` });
  const token = await resolveToken(client);
  if (!client.igUserId || !token) return res.status(500).json({ error: "igUserId/token ausente" });

  const base = (process.env.GRAPH_BASE || "https://graph.instagram.com") + "/v21.0";
  const get = async (path, params) => {
    const url = new URL(`${base}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    return r.json();
  };

  // permissões concedidas na última conexão (gravadas pelo callback do OAuth)
  let permissoes = null;
  try { permissoes = JSON.parse(await kvGet(`igtoken:client:${client.id}`)).permissions || null; } catch { /* token antigo ou de env */ }

  // ---- resposta privada de teste (só quando pedida) ----
  if (q.responder) {
    const commentId = String(q.responder);
    const once = await markOnce(`privreply:${commentId}`);
    if (!once.fresh) return res.status(409).json({ error: "este comentário já recebeu a resposta privada de teste" });
    try {
      const r = await fetch(`${base}/${client.igUserId}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: { comment_id: commentId },
          message: { text: String(q.texto || "Teste do FlowPilot: resposta privada a um comentário.").slice(0, 500) },
        }),
      });
      const j = await r.json();
      return res.status(j.error ? 400 : 200).json({ client: clientId, permissoes, resposta_privada: j.error ? { erro: j.error.message, codigo: j.error.code } : j });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }

  // ---- leitura ----
  const limite = Math.min(Math.max(parseInt(q.posts, 10) || 8, 1), 20);
  const media = await get(`${client.igUserId}/media`, { fields: "id,media_type,timestamp,caption,comments_count,permalink", limit: String(limite) });
  if (media.error) return res.status(400).json({ client: clientId, permissoes, erro_ao_listar_posts: media.error.message });

  const posts = [];
  let contados = 0, devolvidos = 0;
  for (const m of media.data || []) {
    const post = { id: m.id, tipo: m.media_type, quando: m.timestamp, legenda: curto(m.caption, 40), link: m.permalink, comments_count: m.comments_count || 0 };
    contados += post.comments_count;
    if (post.comments_count > 0) {
      const c = await get(`${m.id}/comments`, { fields: "id,text,username,timestamp", limit: "25" });
      if (c.error) post.erro_ao_ler = { mensagem: c.error.message, codigo: c.error.code };
      else {
        post.comentarios = (c.data || []).map((x) => ({ id: x.id, de: x.username || null, texto: curto(x.text, 80), quando: x.timestamp }));
        devolvidos += post.comentarios.length;
      }
    }
    posts.push(post);
  }

  let leitura;
  if (contados === 0) leitura = "Nenhum dos posts consultados tem comentário. Comente em um deles com uma conta comum e abra de novo.";
  else if (devolvidos === 0) leitura = "A API não devolveu nenhum comentário, embora os posts tenham. Ver erro_ao_ler em cada post.";
  else if (devolvidos < Math.min(contados, 25)) leitura = "A API devolveu só parte dos comentários. Conferir de quem são os que vieram (contas com função no app ou qualquer conta).";
  else leitura = "A API devolveu os comentários. Conferir se há comentário de conta sem função no app.";

  return res.status(200).json({
    client: clientId, conta: client.username ? `@${client.username}` : null, permissoes,
    comentarios_nos_posts: contados, comentarios_devolvidos: devolvidos, leitura, posts,
  });
};
