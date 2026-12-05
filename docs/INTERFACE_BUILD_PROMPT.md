# Kanz ul Akhlaq — Game Interface and Shell Build

The game is called Kanz ul Akhlaq (Arabic: كنز الأخلاق), meaning "The Treasure of Good Values". Build it inside its own folder named `kanz-ul-akhlaq`.

## What to build
Build the full playable shell of a values game for children (age 10), on top of the existing Three.js base. The game must look bright, colourful and fun, open with an interesting intro, and run now with a placeholder world and sample data. The real 3D areas, the characters, and the AI content all plug in later with no rewrite.

## Where to build it
Build this in its OWN project folder, separate from the agents. Do not put any of this code in the agents folders, and do not import anything from them. The game is a Three.js and TypeScript project. The agents are a separate Python project. Keeping them apart avoids merge conflicts.

## Stack (keep the existing one)
- Three.js, Vite, TypeScript, Rapier.
- Build the screens as HTML and CSS overlays on top of the game canvas. No heavy UI framework.

## The rule that matters most
Nothing is hardcoded. The world, the interiors, the trigger zones, the spots, the objects, and the scene content all come from JSON data files. Feed sample JSON now. Later the real files and the AI recipe use the same shapes, and nothing needs rewriting.

## Part A: The opening (make it interesting)
- When the game starts, play a short cinematic intro: a 3D character shown with a slow moving camera, a bright title, then a big Play button.
- For now use a placeholder character and a simple camera move. The real hero clip drops in later.
- Add a Skip button.

## Part B: The interface screens (in this order)
1. Loading screen (fun, colourful).
2. Start menu: game title, a big Play button, a Settings button.
3. Hero select: two big cards, Yusuf and Mariyam. The child picks one. Store the choice in one place.
4. Map screen: shows the areas to enter. For now one placeholder area and one real room.
5. In-game HUD: a points counter (stars), the current task text at the top, a hint button, a pause button.
6. Dialogue box: at the bottom. Character name, a space for a portrait, the text, a Next button.
7. Choice popup: two or three big friendly buttons when the child must decide what to do.
8. Pause and settings: resume, sound on or off, back to menu.
9. Reward screen: stars earned, the value that was learned, a Continue button, a little celebration animation.

## Part C: The world and interior system (the core)
- World loader: one function loads any GLB file as the current area. No area name hardcoded.
- Real interior ready to test: load the provided GLB (modern_room.glb) as one of the areas, so there is a real room to walk in, not only boxes.
- Interiors on demand: when the hero walks into a door or an area entrance (a trigger zone), load that area's GLB and move the camera inside. Leaving unloads it. Areas are listed in data.
- Trigger zones as data: zones (enter the room, stand near the TV, reach the table) come from a JSON file. Each zone says what to do: change the camera view, load an area, or start a scene.
- Camera views: support a different camera setup per zone (for example a closer view near the TV), driven by the zone data.
- Spots as data: named spots (bed, desk, table, sofa) come from JSON, and are used to place objects and start activities.
- Objects as data: which object sits on which spot comes from the recipe, not from code.

## Part D: Scene content is data
- Everything the child sees in a scene (the task, the dialogue, the choices, the objects placed, the stars) comes from one recipe JSON object. Feed a sample recipe now. The AI produces the same shape later.

## Part E: Make it engaging for a 10 year old
- Bright, vibrant colours. Warm and friendly, not a loud arcade look.
- Big rounded buttons, large readable text, clear icons.
- Small rewarding touches: stars pop with a little bounce, a gentle celebration on the reward screen, soft hover and click feedback.
- Sound: no background music. Soft natural sounds only (birds, a gentle breeze, a soft chime on reward), and the sound can be turned off.
- Short, kind, simple wording a child understands.

## Branding, title and sounds
- The game title is Kanz ul Akhlaq. Show it on the start screen using the provided title.svg (a colourful Arabic title كنز الأخلاق with the Latin name and the line "The Treasure of Good Values"). Keep the Arabic on top, large and bright.
- Use a rounded, friendly web font for the Latin text. For any Arabic text in the game, use a clear Arabic web font (for example Amiri or Noto Naskh Arabic) so the letters shape correctly and read right to left.
- Sounds: use the provided sound files in the sounds folder. No music, only these soft effects:
  - click.wav on button taps
  - pop.wav when an object is picked up or placed
  - star.wav when a star is earned
  - reward.wav on a correct choice
  - level_complete.wav on the reward screen
  - chime.wav as a soft general confirm
  - wrong_soft.wav on a wrong choice (gentle, never harsh)
- A soft natural ambience (birds or a gentle breeze) may play quietly in the world, and the sound can be turned off in settings.

## Files and sample data to include
- sample_world.json, areas.json, zones.json, spots.json, and sample_recipe.json, each with a small working example.
- Load modern_room.glb as the first real area, with a few spots marked in spots.json.
- A placeholder outdoor area (ground plus a few coloured boxes) loaded through the same loader.

## Do not do now
- Do not build the real full world. Use the placeholder outdoor area plus the provided room.
- Do not connect any AI agent.
- Do not touch or import the agents project.
- Do not hardcode areas, zones, spots, objects, or scenes. Everything reads from JSON.

## Start now
Begin building straight away. Set up the project in the `kanz-ul-akhlaq` folder, create the screens and the world system, wire in the sample data, the title and the sounds, and get a playable first version running. Work only inside this game folder.

## Done when
The intro plays, Play works, a hero can be picked, the map loads, walking into the room loads modern_room.glb and moves the camera inside, standing near a spot changes the camera view, the HUD, dialogue and choice all work from the sample recipe, stars are earned with a little celebration, and the menu returns. All of it bright, colourful and child friendly.
