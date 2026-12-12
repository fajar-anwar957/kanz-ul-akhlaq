"""Export the open .blend scene to a GLB next to the blend file (or --out path)."""
import bpy
import sys
from pathlib import Path

argv = sys.argv
out = None
if '--' in argv:
  args = argv[argv.index('--') + 1:]
  if args:
    out = Path(args[0])

blend = Path(bpy.data.filepath)
if out is None:
  out = blend.with_suffix('.glb')

out.parent.mkdir(parents=True, exist_ok=True)

# Apply modifiers / make sure we export what you see
bpy.ops.export_scene.gltf(
  filepath=str(out),
  export_format='GLB',
  export_apply=True,
  export_texcoords=True,
  export_normals=True,
  export_materials='EXPORT',
  export_cameras=False,
  export_lights=False,
  export_yup=True,
)

print(f'EXPORTED {out} ({out.stat().st_size} bytes)')
