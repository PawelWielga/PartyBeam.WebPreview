// Optional offline artifact. Pages serves site/ directly.
const fs = require("node:fs");
const path = require("node:path");
const source = name => fs.readFileSync(path.join(__dirname,"site",name),"utf8");
const scripts = [];
const html = source("index.html")
  .replace('<link rel="stylesheet" href="style.css">',()=>"<style>"+source("style.css")+"</style>")
  .replace(/<script defer src="([\w-]+\.js)"><\/script>/g,(_,name)=>{
    scripts.push("<script>"+source(name).replaceAll("</script>","<\\/script>")+"</script>");
    return "";
  })
  .replace("</body>",()=>scripts.join("\n")+"\n</body>");
fs.writeFileSync(process.argv[2] || "PartyBeam-PC.html",html);

