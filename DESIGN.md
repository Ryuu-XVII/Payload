# Payload design

Payload opens in dark mode with a graphite background, white text and cobalt actions. In **Settings → Appearance**, choose **Light** for a light surface or **Device** to follow Android. The preference stays on the phone. Manrope sets the headings and button labels. The system typeface handles release notes, package IDs and version text.

## Library

The featured app changes every hour. A new app or update takes the card as soon as it appears in the catalog and keeps it for the rest of that hour and the next. After that, the card alternates between news (available updates and apps first published in the last seven days) and the rest of the library. It holds still while an APK is downloading or installing. The featured app appears once. Show the rest in compact rows with app icons from the publisher. Show the package ID when names are shared.

Search matches names and Android package IDs. The catalog filter narrows results to updates, installed apps, apps absent from the phone or verified downloads awaiting installation. Search and filters include the featured app. Opening details and returning preserves the selection.

## App details

Build the detail header and featured Library card from the same publisher icon shown beside the app name. Keep its artwork sharp and blend the edges into a blurred copy that fills the banner. Center the artwork on the detail screen and place it on the right of the card to leave room for text. Both views use the icon already in the catalog, so publishers only need to supply one PNG.

Show the selected app's icon, name and package ID beneath the header. Show installed and latest versions alongside APK size. When only an older build is compatible, show its version, size and release notes separately from the latest version.

Anchor download, installation, progress and recovery controls above the navigation inset. Show **Download verified** only when the stored APK matches the selected release and can be installed. Android handles the final confirmation.

Use touch targets at least 48 dp across, scalable text, Android ripple, system Back and live announcements for meaningful changes. Stack actions and release facts vertically for larger fonts. Loading uses static skeleton rows. Empty and error states name the next action.

## Assets

Run `python scripts/generate-brand.py` with Pillow installed to regenerate the folded P and the Android launcher layers. The arrow is cut out of the foreground to work with Android's adaptive and monochrome masks.

`mobile/assets/orbit.png` is the bundled illustration for the welcome screen before the owner connects to the store.

<details>
<summary>Artwork prompt used with the built-in image generator and the approved cobalt mockup</summary>

Use case: illustration-story. Create a single art asset for the Android app in the reference. Extract and recreate ONLY the beautiful full bleed panoramic space landscape illustration used on the right hand screen, extending it to all edges. Wide 16:9 landscape aspect. Crisp high detail cinematic sci-fi space art as in that illustration: midnight black navy sky full of tiny bright white stars and a few small moons, gigantic blazing warm orange and copper ringed gas giant dominating the right half of the sky, its luminous thin diagonal rings sweep up from mid left toward the top right. A dramatic distant spine of jagged glacial mountain peaks with intricate sapphire-blue ridges in the bottom third, reflected in a still midnight alpine lake with a warm vertical streak of orange light shimmering across the water on the right and cobalt reflections, dark rugged rocky outcrop silhouette at the bottom, a solitary very small astronaut looking up at the vista in the lower middle at 57 percent x. Preserve the reference's scale, deep rich blacks and crisp painterly retro-futurist atmosphere. Keep the top left and center-left dark and spacious. Main planet center at 79% across, 34% down, large and slightly cropped at right. Full continuous illustration, NO text, NO typography, NO buttons, NO phone mockup, NO UI, NO statusbar, NO frame, no borders or logos. No collages. One single rich illustrated panorama alone, all the way to the edges.

</details>
