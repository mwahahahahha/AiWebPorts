package ghidra.framework.store;

import java.util.concurrent.atomic.AtomicLong;

/**
 * Browser compatibility replacement for Ghidra's FileIDFactory.
 *
 * <p>The original Ghidra 12.2 implementation creates a temporary {@link java.net.ServerSocket}
 * on every call to obtain a unique value. CheerpJ 5.0 (Java 25 preview) does not implement the
 * native method {@code sun.nio.ch.UnixDispatcher.init}, so creating any socket throws
 * {@code UnsatisfiedLinkError}, which Ghidra does not catch (it expects only {@code IOException}).
 * Project file creation calls this method, so importing a program failed.
 *
 * <p>This class has the same package, name and public method as the original and is placed first in
 * the fat JAR so the JVM loads it instead of the original class. It generates a unique ID from the
 * monotonic clock, an atomic counter and a per-session random value, without using sockets.
 */
public class FileIDFactory {

	private static final AtomicLong COUNTER = new AtomicLong();
	private static final long SESSION = System.nanoTime() ^ (long) (Math.random() * 0x100000000L);

	private FileIDFactory() {
	}

	public static String createFileID() {
		try {
			Thread.sleep(1);
		}
		catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		}
		long id = COUNTER.incrementAndGet();
		return Long.toHexString(SESSION) + "-" + Long.toHexString(System.nanoTime()) + "-"
			+ Long.toHexString(id);
	}
}
