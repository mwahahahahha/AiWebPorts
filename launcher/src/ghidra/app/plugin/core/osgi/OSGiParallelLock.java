package ghidra.app.plugin.core.osgi;

import java.io.Closeable;

/**
 * Browser compatibility replacement for Ghidra's OSGiParallelLock.
 *
 * <p>The original Ghidra 12.2 class calls {@link java.nio.channels.FileChannel#lock()} while
 * creating the scripting plugin. CheerpJ 5.0 (Java 25 preview) throws a
 * {@code NullPointerException} from {@code sun.nio.ch.FileLockTable.add()} for that call, so
 * {@code GhidraScriptMgrPlugin} failed to construct and Ghidra showed an "Error Restoring
 * Plugins" dialog when a program opened. A browser tab has one Ghidra user, so this drop-in
 * class with the same package, name and public API makes the lock a no-op.
 */
public class OSGiParallelLock implements Closeable {

	public OSGiParallelLock() {
	}

	@Override
	public void close() {
	}
}
