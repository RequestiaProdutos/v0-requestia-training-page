import { initBotId } from "botid/client/core";

initBotId({
  protect: [
    {
      path: "/api/send-email",
      method: "POST",
      advancedOptions: { checkLevel: "basic" },
    },
    {
      path: "/api/send-email-contact",
      method: "POST",
      advancedOptions: { checkLevel: "basic" },
    },
  ],
});
