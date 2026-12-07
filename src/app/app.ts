import { Component } from '@angular/core';

@Component({
  selector: 'app-root',
  template: '<h1 class="title">Hello v3 ({{ version }})</h1>',
})
export class App {
  version = 3
}
