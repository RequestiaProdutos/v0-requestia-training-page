const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadModule(file, mocks) {
  const filename = path.resolve(__dirname, "..", file);
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
    fileName: filename,
  }).outputText;
  const loaded = new Module(filename, module);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(path.dirname(filename));
  const originalRequire = loaded.require.bind(loaded);
  loaded.require = (name) =>
    Object.hasOwn(mocks, name) ? mocks[name] : originalRequire(name);
  loaded._compile(compiled, filename);
  return loaded.exports;
}

const routes = [
  {
    path: "/api/send-email",
    file: "app/api/send-email/route.tsx",
    payload: {
      level: "essentials",
      training: {},
      participant: {
        fullName: "Teste",
        role: "Analista",
        company: "Empresa",
        email: "teste@example.com",
        phone: "123456789",
      },
    },
    expectedEmails: 2,
  },
  {
    path: "/api/send-email-contact",
    file: "app/api/send-email-contact/route.tsx",
    payload: {
      name: "Teste",
      email: "teste@example.com",
      phone: "123456789",
      message: "Mensagem",
    },
    expectedEmails: 1,
  },
];

test("o cliente protege as duas rotas no mesmo modo que o servidor", () => {
  let protectedRoutes;
  loadModule("instrumentation-client.ts", {
    "botid/client/core": {
      initBotId: ({ protect }) => {
        protectedRoutes = protect;
      },
    },
  });
  assert.deepEqual(protectedRoutes, routes.map(({ path }) => ({
    path,
    method: "POST",
    advancedOptions: { checkLevel: "basic" },
  })));
});

for (const route of routes) {
  for (const scenario of ["bot", "unavailable", "human"]) {
    test(`${route.path}: ${scenario}`, async () => {
      const emails = [];
      let bodyRead = false;
      const { POST } = loadModule(route.file, {
        "botid/server": {
          checkBotId: async (options) => {
            assert.deepEqual(options, { advancedOptions: { checkLevel: "basic" } });
            if (scenario === "unavailable") throw new Error("Indisponível");
            return { isBot: scenario === "bot" };
          },
        },
        "next/server": {
          NextResponse: {
            json: (body, options) => ({ body, status: options?.status ?? 200 }),
          },
        },
        nodemailer: {
          createTransport: () => ({
            sendMail: async (email) => emails.push(email),
          }),
        },
        "@/lib/email/templates": { renderParticipantEmail: async () => "" },
        "@/lib/email/templates/internal": { renderInternalEmail: async () => "" },
        "@/lib/email/templates/contact": { renderContactInternalEmail: async () => "" },
      });
      const originalConsoleError = console.error;
      if (scenario === "unavailable") console.error = () => {};
      let response;
      try {
        response = await POST({
          json: async () => {
            bodyRead = true;
            return route.payload;
          },
        });
      } finally {
        console.error = originalConsoleError;
      }
      assert.equal(response.status, scenario === "bot" ? 403 : scenario === "unavailable" ? 503 : 200);
      assert.equal(bodyRead, scenario === "human");
      assert.equal(emails.length, scenario === "human" ? route.expectedEmails : 0);
    });
  }
}
