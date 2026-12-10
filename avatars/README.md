# avatars

Put your avatar model files (`.glb`) in this folder, then pick them under
**Avatar > Model** in the VorTuber window.

Nothing in this folder is uploaded to GitHub (see `.gitignore`).
Do not commit Vortex files to the repository.

## How a model is used (experimental)

VorTuber looks for these parts by node name (case and `_`/`-`/spaces ignored):

| Part        | Names it tries                                          |
|-------------|---------------------------------------------------------|
| head        | `Head`                                                  |
| torso       | `UpperTorso`, `Torso`, `Chest`, `Body`                  |
| hips        | `LowerTorso`, `Hips`, `Pelvis`                          |
| upperArmL/R | `LeftUpperArm`, `LeftArm`, `LArm`, ... / `Right...`      |
| lowerArmL/R | `LeftLowerArm`, `LeftForearm`, ... / `Right...`          |
| upperLegL/R | `LeftUpperLeg`, `LeftLeg`, `LLeg`, ... / `Right...`      |
| lowerLegL/R | `LeftLowerLeg`, `LeftShin`, ... / `Right...`             |

- The **head** and **torso** are required. Everything else is optional.
- If a lower arm or leg is missing, that limb moves as one solid block.
- Parts turn at their top (arms, legs) or bottom (head, torso). Nothing is stretched.
- Meshes that are not one of the parts (hats, hair, accessories) follow the nearest part.
- The model should stand with arms hanging down and face the front (+Z in glTF).
- VorTuber draws its own face on the front of the head.

If your model uses different names, copy `rig-map.example.json` to
`rig-map.json` in this folder and fill in the node names, then reload.
