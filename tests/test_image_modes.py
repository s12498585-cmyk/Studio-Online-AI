import unittest
from unittest.mock import MagicMock, patch
import server
import inference


class ImageModes(unittest.TestCase):
    @patch.dict('sys.modules', torch=MagicMock(), PIL=MagicMock(), diffusers=MagicMock())
    def test_modes(self):
        pipe = MagicMock()
        original = pipe.scheduler
        request = dict(kind='create', ratio='1', prompt='apple')
        self.assertFalse(server.valid(dict(request, mode='invalid')))
        with patch.object(inference, 'load', return_value=(pipe, None)):
            for mode, size, steps in [('fast', 320, 8), ('quality', 512, 18), (None, 512, 18)]:
                data = dict(request, mode=mode) if mode else request
                self.assertTrue(server.valid(data))
                inference.run(data)
                args = pipe.call_args.kwargs
                self.assertEqual((args['width'], args['height'], args['num_inference_steps']), (size, size, steps))
                self.assertIs(pipe.scheduler, original)
