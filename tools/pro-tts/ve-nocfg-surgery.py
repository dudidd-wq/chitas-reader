# Remove the internal CFG batch doubling from BlueV3 vector_estimator: output == original with cfg_scale=1 (cond branch only).
import onnx, sys
from onnx import helper
src, dst = sys.argv[1], sys.argv[2]
m = onnx.load(src)
g = m.graph
DUP = {'/Concat_1', '/Concat_3', '/Concat_6', '/Concat_7', '/Concat_8', '/Concat_9', '/Concat_10'}
out_names = {o.name for o in g.output}
new = []
for n in g.node:
    if n.name in DUP:
        new.append(helper.make_node('Identity', [n.input[0]], list(n.output), name=n.name + '_nocfg')); continue
    if n.op_type == 'Add' and list(n.input) == ['/Slice_1_output_0', '/Mul_5_output_0']:
        new.append(helper.make_node('Identity', ['/vf/Mul_5_output_0'], list(n.output), name=n.name + '_nocfg')); continue
    new.append(n)
del g.node[:]; g.node.extend(new)
onnx.checker.check_model(m)
onnx.save(m, dst)
print('ok', dst)
