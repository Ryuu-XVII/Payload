const { withDangerousMod } = require('expo/config-plugins');
const { copyFile, mkdir } = require('node:fs/promises');
const { join } = require('node:path');

// Keep asset and component notices in standalone Android builds.
module.exports = config => withDangerousMod(config, ['android', async result => {
  const { projectRoot, platformProjectRoot } = result.modRequest;
  const destination = join(platformProjectRoot, 'app/src/main/assets/licenses');
  await mkdir(destination, { recursive: true });
  await copyFile(join(projectRoot, 'node_modules/@expo-google-fonts/manrope/LICENSE_FONT'), join(destination, 'Manrope.txt'));
  await copyFile(join(projectRoot, 'node_modules/@expo/vector-icons/LICENSE'), join(destination, 'ExpoVectorIcons.txt'));
  await copyFile(join(projectRoot, 'node_modules/@react-native-masked-view/masked-view/LICENSE'), join(destination, 'MaskedView.txt'));
  return result;
}]);
