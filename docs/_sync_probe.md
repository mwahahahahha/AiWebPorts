13. **Cold startup is slow.** A cold start must load the CheerpJ runtime, the 75.8 MiB fat
    JAR and the Ghidra runtime tree. The longest silent pause (after `Using log file`) was
    Ghidra's `GModule` checking every file under module `data/` folders with one HTTP
    request per file; the generated data-file index removes that walk. In the cloud test
    browser the User Agreement then appeared about 30-50 seconds after page load and the
    front end about 40 seconds after accepting. A slow network or machine can take longer.
    If startup stops responding, clear the site data (IndexedDB `cjFS_/files/`) and reopen
    the page: this restored startup in earlier tests, and the root cause of those earlier
    stalls was not isolated.
14. **Front-end Log panel stays empty.** Log4j logs two harmless errors at startup
    (`Error processing element LogPanelAppender ... CLASS_NOT_FOUND` and `Unable to locate
    appender "logPanel"`): it cannot load Ghidra's custom `LogPanelAppender` class from the
    fat JAR. Ghidra's Front-end Log panel therefore receives no messages. Use the **Log**
    button on the web page to see the startup and runtime console output.
