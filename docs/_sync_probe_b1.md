## Performance limitations

1. **Cold startup is slow in the cloud browser.** Every resource is a separate HTTP request and
   the preview proxy adds latency per request. The generated data-file index
   (`web/Ghidra/web-data-index.txt`) removes per-file probes for extension lookups. Observed
   after that change: User Agreement about 30-50 seconds after page load, front end about
   40 seconds after accepting (earlier builds: 4-6 minutes; 5-8 minutes in the first tests).
   Warm browser cache reduces this on later starts.
2. **CheerpJ executes Java through interpretation/JIT-in-JS.** CPU-heavy analysis (auto
   analysis of large binaries, large graphs) is much slower than a desktop JVM. Memory use
   is limited by the browser tab and WASM memory limits.
3. **Download size:** about 76 MiB for `ghidra-web.jar` plus about 134 MiB of runtime tree
   (including 80 MiB of module JARs that are only needed to build the fat JAR and source
   assets). The hosted site is large for a static site; trimming module JARs from the
   runtime tree is possible in a future build.
4. **No streaming compression of the fat JAR during Range requests.** Hosting must support
   HTTP Range requests and should not apply on-the-fly compression to partial JAR responses
   (the CheerpJ server guide warns about this for Firefox).
