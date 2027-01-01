// Regressão da interface real com dados efêmeros. Não liga o OpenCode.
import { createServer } from "node:http";
import { once } from "node:events";
import { chromium, firefox, webkit } from "playwright-core";
import assert from "node:assert/strict";
import test from "node:test";
import { serveStatic } from "../app/server/lib/serve-static.ts";

const drivers = { chromium, firefox, webkit };

const engine = process.env.VISIUM_BROWSER || "chromium";
assert(["chromium", "firefox", "webkit"].includes(engine));

test("Visium no navegador " + engine, async t => {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    if (await serveStatic(res, path)) return;
    res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const browser = await drivers[engine].launch({
    headless: process.env.VISIUM_SHOW !== "1",
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, [], "Browser runtime errors"));
  const sessions = [{ id: "a", title: "Oficina", busy: true }, { id: "b", title: "Agenda" }];
  const options = ["Azul", "Verde"].map(value => ({ value, label: value }));
  const fields = [
    { key: "cor", title: "Cor", type: "string", options, custom: true },
    { key: "tons", title: "Tons", type: "multiselect", options, custom: true },
    { key: "fixa", title: "Escolha fechada", type: "string", options, custom: false },
  ];
  let forms = [{ id: "q", metadata: { kind: "question" }, fields }];
  const replies = [];
  const routes = {
    "/folders": { folders: [{ id: "test", name: "Teste" }], sessionFolders: {} },
    "/sessions": { sessions },
    "/agents": { canManage: true, agents: [{ id: "plan", name: "Plan", mode: "primary" }] },
    "/models": { models: [] },
    "/config": { visium: { activeSkin: "neon-minimal", lastSessionId: "a" } },
    "/health": { engine: { state: "ready" }, audio: { enabled: true, state: "ready", lastError: null }, companion: { state: "ready", mode: "summary", profiles: [] }, voice: { state: "ready", error: null, profile: "kokoro-alex", active: false, phase: "idle", sessionId: null, profiles: [{ id: "kokoro-alex", name: "Kokoro · Alex" }, { id: "kokoro-dora", name: "Kokoro · Dora" }] } },
    "/skins": { skins: [], active: "neon-minimal" },
    "/sessions/b/messages": { messages: [{ type: "user", text: "Agenda de amanhã" }] },
  };
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.slice(4);
    if (path === "/events") return route.fulfill({ status: 204 });
    if (path === "/config/companion-voice" && request.method() === "POST") {
      Object.assign(routes["/health"].voice, { profile: request.postDataJSON().id, state: "loading", error: null });
      return route.fulfill({ json: { ok: true, voice: routes["/health"].voice } });
    }
    if (path === "/config/speech-mode" && request.method() === "POST") {
      routes["/health"].companion.mode = request.postDataJSON().mode;
      return route.fulfill({ json: { ok: true } });
    }
    if (path === "/voice/stop" && request.method() === "POST") {
      assert.equal(request.postDataJSON().sessionId, "a");
      routes["/health"].voice = { active: false, phase: "idle", sessionId: null, profiles: [] };
      return route.fulfill({ json: { ok: true, voice: routes["/health"].voice } });
    }
    if (path === "/config/audio" && request.method() === "POST") {
      const { enabled } = request.postDataJSON();
      routes["/health"].audio = { enabled, state: enabled ? "ready" : "disabled", lastError: null };
      return route.fulfill({ json: { audio: routes["/health"].audio } });
    }
    if (path === "/sessions/a/forms") return route.fulfill({ json: { forms } });
    if (path === "/sessions/a/forms/q/reply") {
      replies.push(request.postDataJSON().answer);
      if (replies.length === 1) return route.fulfill({ status: 503, json: {} });
      forms = [];
      return route.fulfill({ json: { ok: true } });
    }
    if (path === "/agents" && request.method() === "POST") {
      const data = request.postDataJSON();
      if (data.id === "plan") return route.fulfill({ status: 409, json: { error: "Nome reservado" } });
      routes["/agents"].agents.push({ ...data, name: data.id });
      return route.fulfill({ json: { ok: true } });
    }
    if (path === "/agents/revisor" && request.method() === "PUT") {
      Object.assign(routes["/agents"].agents[1], request.postDataJSON());
      return route.fulfill({ json: { ok: true } });
    }
    if (path === "/agents/revisor" && request.method() === "DELETE") {
      routes["/agents"].agents.pop();
      return route.fulfill({ json: { ok: true } });
    }
    if (request.method() !== "GET") return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: routes[path] ?? { messages: [], permissions: [], forms: [] } });
  });
  const find = selector => page.locator(selector);
  const click = selector => find(selector).click();
  const composer = find("#composer-input");
  const submit = find(".form-actions button");
  await page.goto("http://127.0.0.1:" + server.address().port);

  await t.test("Estado e controles de ditado", async () => {
    await page.getByText("Ditado: pronto · Ctrl direito", { exact: true }).waitFor();
    await click("[data-view=config]");
    await find("#audio-enabled").uncheck();
    await page.getByText("Ditado: desativado", { exact: true }).last().waitFor();
    await find("#audio-retry").click();
    await page.getByText("Ditado: pronto · Ctrl direito", { exact: true }).last().waitFor();
    assert.equal(await find("#audio-enabled").isChecked(), true);
    await click("[data-view=chat]");
  });

  await t.test("Configuração acompanha carga da voz e não mostra erros vazios", async () => {
    routes["/health"].voice.state = "loading";
    await click("[data-view=config]");
    await page.getByText("Carregando…", { exact: true }).waitFor();
    assert.equal(await find("#panel-body .panel-error:visible").count(), 0);
    routes["/health"].voice.state = "ready";
    await page.getByText("Pronta", { exact: true }).waitFor();
    await find("#config-voice-profile").selectOption("kokoro-dora");
    await page.getByText("Carregando…", { exact: true }).waitFor();
    assert.equal(await find("#config-voice-profile").inputValue(), "kokoro-dora");
    routes["/health"].voice.state = "error";
    routes["/health"].voice.error = "Não foi possível carregar a voz de teste.";
    await find("#config-voice-error").waitFor({ state: "visible" });
    assert.match(await find("#config-voice-error").textContent(), /voz de teste/);
    Object.assign(routes["/health"].voice, { state: "ready", error: null });
    await page.getByText("Pronta", { exact: true }).waitFor();
    await find("#config-voice-error").waitFor({ state: "hidden" });
    assert.equal(await find("#panel-body .panel-error:visible").count(), 0);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    const box = await find("#speech-mode").boundingBox();
    assert.ok(box.width > 220 && box.x + box.width <= 390);
    await page.setViewportSize({ width: 1280, height: 800 });
    await click("[data-view=chat]");
  });

  await t.test("Preferência de leitura, comentário persistente e botão de parar voz", async () => {
    await click("[data-view=config]");
    assert.equal(await find("#speech-mode").inputValue(), "summary");
    await find("#speech-mode").selectOption("full");
    await page.getByText("Preferência de leitura salva", { exact: true }).waitFor();
    await click("[data-view=chat]");
    await click("[data-view=config]");
    assert.equal(await find("#speech-mode").inputValue(), "full");
    await find("#speech-mode").selectOption("summary");
    await click("[data-view=chat]");
    routes["/health"].voice = { active: true, phase: "speaking", sessionId: "a", profiles: [] };
    await page.evaluate(async () => {
      const ui = await import("/core/voice.ts");
      ui.showVoiceSession("a");
      ui.updateCompanionText("a", "Dois testes passaram; falta revisar a tela.");
    });
    await find("#voice-stop").waitFor({ state: "visible" });
    await page.waitForTimeout(1200); // Health polling must preserve the comment.
    assert.equal(await find("#companion-comment").textContent(), "Dois testes passaram; falta revisar a tela.");
    assert.equal(await find("#voice-label").textContent(), "Falando…");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await click("#voice-stop");
    await find("#voice-activity").waitFor({ state: "hidden" });
    await page.evaluate(async () => { (await import("/core/voice.ts")).showVoiceSession("b"); });
    assert.equal(await find("#companion-comment").isHidden(), true);
    await page.evaluate(async () => { (await import("/core/voice.ts")).showVoiceSession("a"); });
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await t.test("Validação, campo fechado e exclusividade entre texto e opção", async () => {
    await submit.click();
    assert.equal(await find(".missing").count(), 3);
    assert.equal(replies.length, 0);
    assert.equal(await find(".form-custom").count(), 2);
    const text = find(".form-custom").first();
    await text.fill("Roxo");
    await click('[name=cor][value=Azul]');
    assert.equal(await text.inputValue(), "");
    await text.fill("Lilás");
    assert.equal(await find("[name=cor]:checked").count(), 0);
    await click("[name=tons][value=Azul]");
    await click("[name=tons][value=Verde]");
    await find(".form-custom").last().fill("  Café & chá  ");
    await click("[name=fixa][value=Verde]");
  });

  await t.test("Troca de conversa e recarga com perguntas pendentes", async () => {
    await find(".session-title").last().click();
    await composer.fill("Rascunho da agenda");
    await page.reload();
    await find(".question-pending").waitFor();
    assert.equal(await composer.inputValue(), "Rascunho da agenda");
    await click(".question-pending");
    await submit.waitFor();
    assert.equal(await find("[name=tons]:checked").count(), 2);
    assert.equal(await find(".form-custom").first().inputValue(), "Lilás");
    assert.equal(await composer.inputValue(), "");
  });

  await t.test("Tela estreita, falha 503 e reenvio sem duplicação", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await submit.click();
    await page.getByText(/Falha no envio/).waitFor();
    await submit.dblclick();
    await submit.waitFor({ state: "hidden" });
    assert.equal(replies.length, 2);
    assert.deepEqual(replies[0], { cor: "Lilás", tons: ["Azul", "Verde", "Café & chá"], fixa: "Verde" });
    assert.deepEqual(replies[1], replies[0]);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("visium:forms:a")), null);
    await page.setViewportSize({ width: 1280, height: 800 });
  });

  await t.test("Rascunhos independentes, menção, falha ao criar e exclusão recusada", async () => {
    await click("#new-session");
    await composer.fill("@pl");
    await page.keyboard.press("Tab");
    assert.equal(await composer.inputValue(), "@plan ");
    await click("#new-plan");
    assert.equal(await composer.inputValue(), "");
    await composer.fill("Plano de teste");
    await click("#composer-send");
    await find(".toast").waitFor();
    assert.equal(await composer.inputValue(), "Plano de teste");
    await click("#new-session");
    assert.equal(await composer.inputValue(), "@plan ");
    page.once("dialog", dialog => dialog.dismiss());
    await find(".session-folder").first().click();
    await page.getByRole("menuitem", { name: "Apagar conversa" }).click();
    assert.equal(await find(".session-title").count(), 2);
    assert.deepEqual(errors, []);
  });

  await t.test("Criar, editar, chamar e excluir agente personalizado", async () => {
    await click("[data-view=agents]");
    await click("#agent-new");
    const save = find(".agent-form [type=submit]");
    const instructions = find("[name=instructions]");
    await find("[name=id]").fill("plan");
    await find("[name=description]").fill("Revisa textos");
    await instructions.fill("Revise o texto de entrada.");
    await save.click();
    await page.getByText("Nome reservado").waitFor();
    assert.equal(await instructions.inputValue(), "Revise o texto de entrada.");
    await find("[name=id]").fill("revisor");
    await save.click();
    await page.getByText("Editar", { exact: true }).click();
    assert.equal(await find("[name=id]").isEditable(), false);
    await instructions.fill("Revise em português.");
    await save.click();
    await page.getByText("Conversar", { exact: true }).click();
    assert.equal(await composer.inputValue(), "@revisor ");
    assert.equal(routes["/agents"].agents[1].instructions, "Revise em português.");
    await composer.fill("@rev");
    await find(".mention-item").waitFor();
    await click("[data-view=agents]");
    await page.getByText("Conversar", { exact: true }).click();
    assert.equal(await composer.inputValue(), "@revisor ");
    await click("[data-view=agents]");
    page.once("dialog", dialog => dialog.accept());
    await page.getByText("Excluir", { exact: true }).click();
    await find(".panel-list .panel-card").first().waitFor();
    await page.getByText("Excluir", { exact: true }).waitFor({ state: "detached" });
    await click("[data-view=chat]");
    await composer.fill("@revi");
    assert.equal(await find(".mention-dd").isHidden(), true);
    assert.deepEqual(errors, []);
  });
});
