package web;

import java.io.File;
import java.lang.reflect.Field;
import java.nio.file.Files;

import javax.swing.ToolTipManager;

import docking.framework.SplashScreen;
import generic.jar.ResourceFile;
import ghidra.GhidraApplicationLayout;
import ghidra.GhidraLauncher;
import ghidra.base.help.GhidraHelpService;
import ghidra.framework.Application;
import ghidra.framework.GhidraApplicationConfiguration;
import ghidra.framework.main.FrontEndTool;
import ghidra.framework.model.ProjectManager;
import ghidra.framework.project.DefaultProjectManager;
import ghidra.util.SystemUtilities;
import ghidra.util.extensions.ExtensionUtils;

/**
 * Browser launcher for Ghidra.
 *
 * <p>Ghidra's normal launcher installs a custom JVM system class loader
 * ({@code ghidra.GhidraClassLoader}), which CheerpJ cannot replace. This class
 * performs the same startup steps as {@code ghidra.GhidraRun} without that
 * class loader, and prints progress markers so the web page can show them.
 */
public class GhidraWebLauncher {

  private static void stage(String message) {
    System.out.println("[ghidra-web] " + message);
    System.out.flush();
  }

  /** DefaultProjectManager has a protected constructor, so a small subclass exposes it. */
  private static class WebProjectManager extends DefaultProjectManager {
    WebProjectManager() {
      super();
    }
  }

  public static void main(String[] args) {
    stage("launcher start");
    Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
      System.err.println("[ghidra-web] UNCAUGHT in " + t.getName() + ": " + e);
      e.printStackTrace();
    });
    try {
      String cp = System.getProperty("java.class.path", "");
      stage("java.class.path=" + cp);
      if (cp.isBlank()) {
        // ClassSearcher reads java.class.path to find extension points. CheerpJ
        // loads classes from the classpath passed to cheerpjRunMain but does not
        // always expose it as a system property.
        System.setProperty("java.class.path", "/app/ghidra-web.jar");
        stage("set java.class.path=/app/ghidra-web.jar");
      }

      // Use Ghidra's single-JAR lookup mode. ClassSearcher then reads the generated
      // EXTENSION_POINT_CLASSES and classModuleTree files instead of opening the
      // 75 MB fat JAR with JarFile (slow and prone to stall under CheerpJ).
      GhidraApplicationLayout layout = new GhidraApplicationLayout(new File("/app")) {
        @Override
        public boolean inSingleJarMode() {
          return true;
        }
      };
      stage("layout roots=" + layout.getApplicationRootDirs());
      stage("settings=" + layout.getUserSettingsDir());
      stage("modules=" + layout.getModules().keySet());

      disableChannelLocking();

      Runnable mainTask = () -> {
        try {
          stage("initializeApplication begin");
          GhidraApplicationConfiguration configuration = new GhidraApplicationConfiguration();
          Application.initializeApplication(layout, configuration);
          stage("initializeApplication done");

          writeLastRun();
          ToolTipManager.sharedInstance().setDismissDelay(
              ToolTipManager.sharedInstance().getDismissDelay() * 2);

          stage("help install begin");
          SplashScreen.updateSplashScreenStatus("Populating Ghidra help...");
          GhidraHelpService.install();
          stage("help install done");

          stage("extensions init begin");
          ExtensionUtils.initializeExtensions();
          stage("extensions init done");

          SystemUtilities.runSwingLater(() -> {
            try {
              stage("create project manager");
              SplashScreen.updateSplashScreenStatus("Creating project manager...");
              ProjectManager pm = new WebProjectManager();

              stage("create front end tool");
              SplashScreen.updateSplashScreenStatus("Creating front end tool...");
              FrontEndTool tool = new FrontEndTool(pm);

              stage("show front end tool");
              tool.setVisible(true);
              stage("startup complete (" + GhidraLauncher.getMillisecondsFromLaunch() + " ms)");
            } catch (Throwable t) {
              System.err.println("[ghidra-web] UI STARTUP FAILED: " + t);
              t.printStackTrace();
            }
          });
        } catch (Throwable t) {
          System.err.println("[ghidra-web] MAIN TASK FAILED: " + t);
          t.printStackTrace();
        }
      };

      Thread mainThread = new Thread(mainTask, "Ghidra");
      mainThread.start();
      stage("launch returned");
    } catch (Throwable t) {
      System.err.println("[ghidra-web] LAUNCHER FAILED: " + t);
      t.printStackTrace();
    }
  }

  /**
   * CheerpJ's FileChannel.tryLock() throws NullPointerException inside
   * sun.nio.ch.FileLockTable.add(). Ghidra's LockFactory probes channel locking and does not catch
   * this failure, so project creation fails. Presetting its cached probe result to false makes
   * Ghidra use its pure-Java FileLocker (lock files) instead. No Ghidra class is modified.
   */
  private static void disableChannelLocking() {
    try {
      Class<?> lockFactory = Class.forName("generic.util.LockFactory");
      Field field = lockFactory.getDeclaredField("supportsChannelLocking");
      field.setAccessible(true);
      field.set(null, Boolean.FALSE);
      stage("channel file locking disabled; using Ghidra FileLocker");
    } catch (Throwable t) {
      stage("could not disable channel file locking: " + t);
    }
  }

  private static void writeLastRun() {
    try {
      File settingsDir = Application.getUserSettingsDirectory();
      ResourceFile rootDir = Application.getApplicationRootDirectory();
      if (settingsDir != null && rootDir != null) {
        File lastRunFile = new File(settingsDir.getParentFile(), "lastrun");
        Files.writeString(lastRunFile.toPath(),
            rootDir.getParentFile().getCanonicalPath() + "\n");
      }
    } catch (Throwable t) {
      System.err.println("[ghidra-web] writeLastRun failed: " + t);
    }
  }
}
