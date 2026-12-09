from dify_plugin import DifyPluginEnv, Plugin

# A person may take minutes to decide; Dify's daemon allows 10 by default.
plugin = Plugin(DifyPluginEnv(MAX_REQUEST_TIMEOUT=600))

if __name__ == "__main__":
    plugin.run()
