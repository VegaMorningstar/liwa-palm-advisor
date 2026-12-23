/* The owner app's one switch (see the server's copy for both settings). This is the website's copy: no server.
   The demo farm's data was saved from the server when the website was built (scripts/build_owner_demo.py), the login is
   demo / demo, and Jamal is the bot's browser copy. The public map, the bot's words and stickers are the website's own files. */
window.OWNER_CFG = {
  backend: "demo",
  public: { maps: "../maps/liwa/", vendor: "../assets/map/vendor/", dash: "../dash/" },
  demo: { data: "demo/data.json", port: "demo/port.js", bot: "../assets/bot/bot.json", media: "../assets/bot/" }
};
