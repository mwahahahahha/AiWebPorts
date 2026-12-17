/* ###
 * IP: GHIDRA
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 * 
 *      http://www.apache.org/licenses/LICENSE-2.0
 * 
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package ghidra.framework;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.*;

import generic.jar.ResourceFile;
import ghidra.util.Msg;
import utility.module.ModuleManifestFile;

/**
 * Browser edition replacement for Ghidra's GModule.
 *
 * <p>The original {@link #accumulateDataFilesByExtension(List, String)} walks every module's
 * {@code data/} directory and calls {@code listFiles()} and {@code isDirectory()} on every entry.
 * On CheerpJ's HTTP file system each of those checks is one HTTP request, so a single extension
 * lookup (for example {@code .theme.properties} at startup) costs hundreds of sequential
 * requests. Ghidra caches results per extension, but startup and later imports look up several
 * extensions.
 *
 * <p>This class has the same package, name and public API as the original. When the runtime tree
 * contains the generated {@code web-data-index.txt} file (see
 * {@code scripts/generate_data_index.py}), extension lookups read that index once instead of
 * probing the file system. Without the index file, or when a module has a build output directory
 * or shadow module, it uses the original directory walk.
 */
public class GModule {
	private final String BUILD_OUTPUT_DIR = "build";
	private static final String DATA_DIR = "data";
	private static final String DATA_INDEX_FILE = "web-data-index.txt";
	private static final String DATA_INDEX_HEADER = "# ghidra-web data index v1";
	private static final HashSet<String> EXCLUDED_DIRECTORY_NAMES = new HashSet<>();

	// Parsed data indexes keyed by index file path; failed paths are remembered so the
	// original directory walk is used without repeated file probes.
	private static final Map<String, Map<String, List<String>>> DATA_INDEX_CACHE = new HashMap<>();
	private static final Set<String> DATA_INDEX_FAILED = new HashSet<>();
	private static final Map<String, Boolean> DATA_INDEX_PRESENT = new HashMap<>();

	// document some of our assumptions
	static {
		EXCLUDED_DIRECTORY_NAMES.add(".svn");
		EXCLUDED_DIRECTORY_NAMES.add("bin");
		EXCLUDED_DIRECTORY_NAMES.add("classes");
		EXCLUDED_DIRECTORY_NAMES.add("developer_scripts");
		EXCLUDED_DIRECTORY_NAMES.add("ghidra_scripts");
		EXCLUDED_DIRECTORY_NAMES.add("help");
		EXCLUDED_DIRECTORY_NAMES.add("os");
		EXCLUDED_DIRECTORY_NAMES.add("resources");
		EXCLUDED_DIRECTORY_NAMES.add("src");
		EXCLUDED_DIRECTORY_NAMES.add("test");
	}

	private ResourceFile moduleRoot;
	private List<ResourceFile> searchRootsByPriority = new ArrayList<>();
	private Set<String> dataSearchIgnoreDirs = new HashSet<>();
	private Set<String> fatJars = new HashSet<>();
	private String dataIndexModulePath;
	private String dataIndexFilePath;

	public GModule(Collection<ResourceFile> appRoots, ResourceFile moduleRoot) {

		if (!moduleRoot.exists()) {
			Msg.error(this, "Attempted to create module for non-existent directory: " + moduleRoot);
		}

		this.moduleRoot = moduleRoot;
		searchRootsByPriority.add(moduleRoot);

		// Locate the optional browser data index next to the application root's modules.
		boolean webTree = false;
		for (ResourceFile appRoot : appRoots) {
			String rootPath = appRoot.getAbsolutePath();
			String modulePath = moduleRoot.getAbsolutePath();
			String prefix = rootPath.endsWith(File.separator) ? rootPath : rootPath + File.separator;
			if (!modulePath.startsWith(prefix)) {
				continue;
			}
			String relativePath = modulePath.substring(prefix.length())
					.replace(File.separatorChar, '/');
			String indexPath = new File(rootPath, DATA_INDEX_FILE).getAbsolutePath();
			webTree = hasDataIndexFile(rootPath, indexPath);
			if (webTree && !relativePath.isEmpty()) {
				dataIndexModulePath = relativePath;
				dataIndexFilePath = indexPath;
			}
			break;
		}

		// The web runtime tree never has a build/ output directory.
		if (!webTree) {
			ResourceFile buildDir = new ResourceFile(moduleRoot, BUILD_OUTPUT_DIR);
			if (buildDir.exists()) {
				searchRootsByPriority.add(buildDir);
			}
		}

		List<ResourceFile> shadowModules = getShadowModuleAcrossRepos(appRoots);
		searchRootsByPriority.addAll(shadowModules);

		// The index only describes moduleRoot itself; use the directory walk when other
		// search roots exist (build output directory or shadow modules).
		if (searchRootsByPriority.size() != 1) {
			dataIndexModulePath = null;
			dataIndexFilePath = null;
		}

		loadModuleInfo();
	}

	private static synchronized boolean hasDataIndexFile(String rootPath, String indexPath) {
		Boolean present = DATA_INDEX_PRESENT.get(rootPath);
		if (present == null) {
			boolean exists = false;
			try {
				exists = new File(indexPath).isFile();
			}
			catch (Throwable t) {
				exists = false;
			}
			present = Boolean.valueOf(exists);
			DATA_INDEX_PRESENT.put(rootPath, present);
		}
		return present.booleanValue();
	}

	private static synchronized Map<String, List<String>> loadDataIndex(String path) {
		Map<String, List<String>> cached = DATA_INDEX_CACHE.get(path);
		if (cached != null) {
			return cached;
		}
		if (DATA_INDEX_FAILED.contains(path)) {
			return null;
		}
		try (BufferedReader reader = new BufferedReader(new InputStreamReader(
			new ResourceFile(path).getInputStream(), StandardCharsets.UTF_8))) {
			String header = reader.readLine();
			if (header == null || !DATA_INDEX_HEADER.equals(header.trim())) {
				DATA_INDEX_FAILED.add(path);
				return null;
			}
			Map<String, List<String>> index = new HashMap<>();
			String line;
			while ((line = reader.readLine()) != null) {
				if (line.isEmpty() || line.startsWith("#")) {
					continue;
				}
				String[] parts = line.split("\t", 3);
				if (parts.length == 2 && "M".equals(parts[0])) {
					index.computeIfAbsent(parts[1], k -> new ArrayList<>());
				}
				else if (parts.length == 3 && "F".equals(parts[0])) {
					index.computeIfAbsent(parts[1], k -> new ArrayList<>()).add(parts[2]);
				}
			}
			DATA_INDEX_CACHE.put(path, index);
			return index;
		}
		catch (Throwable t) {
			Msg.debug(GModule.class, "Browser data index unavailable, using directory walk: " + t);
			DATA_INDEX_FAILED.add(path);
			return null;
		}
	}

	private void loadModuleInfo() {
		try {
			ModuleManifestFile manifestFile = new ModuleManifestFile(moduleRoot);
			dataSearchIgnoreDirs = manifestFile.getDataSearchIgnoreDirs();
			fatJars = manifestFile.getFatJars();
		}
		catch (IOException e) {
			// don't care - if not using moduleManifest to find modules, then we don't
			// care if its missing, and if we are using it to find modules, its too late 
			// at this point and we wouldn't be called here.
		}
	}

	private List<ResourceFile> getShadowModuleAcrossRepos(Collection<ResourceFile> appRoots) {
		List<ResourceFile> list = new ArrayList<>();
		String relativeModulePath = getRelativeModulePath(appRoots);
		if (relativeModulePath == null) {
			return list; // not a nested module application
		}
		for (ResourceFile appRoot : appRoots) {
			ResourceFile moduleInAppRoot = new ResourceFile(appRoot, relativeModulePath);
			if (moduleInAppRoot.equals(moduleRoot)) {
				continue;
			}
			if (moduleInAppRoot.exists()) {
				list.add(moduleInAppRoot);
			}
		}
		return list;
	}

	private String getRelativeModulePath(Collection<ResourceFile> appRoots) {
		String moduleRootPath = moduleRoot.getAbsolutePath();

		for (ResourceFile appRoot : appRoots) {
			String appRootPath = appRoot.getAbsolutePath() + File.separator;

			if (moduleRootPath.equals(appRootPath)) {
				// The module root is an appRoot; it doesn't support nested modules
				return null;
			}

			if (moduleRootPath.startsWith(appRootPath)) {
				return moduleRootPath.substring(appRootPath.length());
			}
		}
		return null;
	}

	public void collectExistingModuleDirs(List<ResourceFile> accumulator,
			String moduleRelativePath) {
		for (ResourceFile moduleSearchRoot : searchRootsByPriority) {
			ResourceFile dir = new ResourceFile(moduleSearchRoot, moduleRelativePath);
			if (dir.exists()) {
				accumulator.add(dir);
			}
		}

	}

	public ResourceFile getModuleRoot() {
		return moduleRoot;
	}

	public void accumulateDataFilesByExtension(List<ResourceFile> accumulator, String extension) {
		if (dataIndexModulePath != null && accumulateFromDataIndex(accumulator, extension)) {
			return;
		}
		for (ResourceFile moduleSearchRoot : searchRootsByPriority) {
			ResourceFile dataDir = new ResourceFile(moduleSearchRoot, DATA_DIR);
			if (dataDir.exists()) {
				accumulateFilesByExtension(extension, dataDir, accumulator);
			}
		}
	}

	private boolean accumulateFromDataIndex(List<ResourceFile> accumulator, String extension) {
		Map<String, List<String>> index = loadDataIndex(dataIndexFilePath);
		if (index == null) {
			return false;
		}
		List<String> files = index.get(dataIndexModulePath);
		if (files == null) {
			return false;
		}
		ResourceFile dataDir = new ResourceFile(moduleRoot, DATA_DIR);
		for (String relativePath : files) {
			if (relativePath.endsWith(extension)) {
				accumulator.add(new ResourceFile(dataDir, relativePath));
			}
		}
		return true;
	}

	public ResourceFile findModuleFile(String relativeDataFilePath) {
		for (ResourceFile moduleSearchRoot : searchRootsByPriority) {
			ResourceFile file = new ResourceFile(moduleSearchRoot, relativeDataFilePath);
			if (file.exists()) {
				return file;
			}
		}
		return null;
	}

	public Set<String> getFatJars() {
		return fatJars;
	}

	private void accumulateFilesByExtension(String extension, ResourceFile dir,
			List<ResourceFile> accumulator) {
		ResourceFile[] children = dir.listFiles();
		for (ResourceFile child : children) {
			if (child.isDirectory()) {
				if (shouldSearch(child)) {
					accumulateFilesByExtension(extension, child, accumulator);
				}
			}
			else {

				// Ignore ._ resource fork files
				if (child.getName().startsWith("._")) {
					continue;
				}

				if (child.getName().endsWith(extension)) {
					accumulator.add(child);
				}
			}
		}
	}

	private boolean shouldSearch(ResourceFile child) {
		String childName = child.getName();
		if (EXCLUDED_DIRECTORY_NAMES.contains(childName)) {
			return false;
		}
		if (dataSearchIgnoreDirs.contains(childName)) {
			return false;
		}
		return true;
	}

	public String getName() {
		return moduleRoot.getName();
	}

	@Override
	public String toString() {
		return getName();
	}

	@Override
	public int hashCode() {
		final int prime = 31;
		int result = 1;
		result = prime * result + ((moduleRoot == null) ? 0 : moduleRoot.hashCode());
		return result;
	}

	@Override
	public boolean equals(Object obj) {
		if (this == obj) {
			return true;
		}
		if (obj == null) {
			return false;
		}
		if (getClass() != obj.getClass()) {
			return false;
		}
		GModule other = (GModule) obj;
		if (moduleRoot == null) {
			if (other.moduleRoot != null) {
				return false;
			}
		}
		else if (!moduleRoot.equals(other.moduleRoot)) {
			return false;
		}
		return true;
	}

}
