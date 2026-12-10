# avatars

Put your avatar model files (`.glb`) in this folder, then pick them under
**Avatar > Model** in the VorTuber window.

Nothing in this folder is uploaded to GitHub (see `.gitignore`).
Do not commit Vortex files to the repository.

## How a model is used (experimental)

Vortex bodies are R6-style, like `male.glb` and `female.glb`: a head, a torso, two arms and
two legs. VorTuber finds the parts by node name (case and `_`/`-`/spaces ignored):

| Part  | Names it tries                         |
|-------|----------------------------------------|
| head  | `Head`                                 |
| torso | `Torso`, `UpperTorso`, `Chest`         |
| armL  | `Left Arm`, `LArm`, `LeftUpperArm`     |
| armR  | `Right Arm`, `RArm`, `RightUpperArm`   |
| legL  | `Left Leg`, `LLeg`, `LeftUpperLeg`     |
| legR  | `Right Leg`, `RLeg`, `RightUpperLeg`   |

- The **torso** is required. If the part names say nothing (the Vortex bodies use
  `R7Body_1` ... `R7Body_5`), VorTuber finds the torso, arms and legs by their position.
- If the model has no head (the Vortex bodies have none), VorTuber adds a plain one.
- Models made in Blockbench (like the Vortex bodies) face -Z and are turned around
  automatically. Add `"facing": "-z"` or `"+z"` to `rig-map.json` to override.
- Like classic R6 animation, each arm and leg is one rigid part that turns at its top
  (shoulder or hip). The head turns at its bottom. Nothing bends or stretches.
- Meshes that are not one of the parts (hats, hair, accessories) follow the nearest part.
- The model should stand with arms hanging down and face the front (+Z in glTF).
- VorTuber draws its own face on the front of the head.

If your model uses different names, copy `rig-map.example.json` to
`rig-map.json` in this folder and fill in the node names, then reload.
