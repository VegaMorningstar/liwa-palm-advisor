/* The owner app's one switch.
   backend: "server"  the owner's own login, their farm's data and the real bot, all from the server this app is served by (api/).
   backend: "demo"    no server: the demo farm (saved when the website was built), login demo / demo, and the bot's browser copy.
   The server's copy says "server". The website's copy (site/owner-app/, written by scripts/build_owner_demo.py) says "demo",
   and also says where the website keeps the public map files. */
window.OWNER_CFG = { backend: "server" };
