
  import { binaryInlined, WorkerLinter } from '../../vendor/harper.js';

  window.HarperEngine = {
      linter: null,
      isLoaded: false,
      isLoading: false,
      init: async function() {
          if (this.isLoaded || this.isLoading) return;
          this.isLoading = true;
          try {
              this.linter = new WorkerLinter({ binary: binaryInlined });
              this.isLoaded = true;
          } catch (e) {
              console.error("Harper load failed:", e);
          }
          this.isLoading = false;
      }
  };
