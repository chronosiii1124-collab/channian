import Foundation
import Vision

// Score 1 cover image or 3-4 sampled video frames for food evidence.
let foodLabels: Set<String> = [
    "food", "seafood", "bread", "cake", "cookie", "pizza", "pasta",
    "soup", "salad", "sandwich", "sushi", "dessert", "ice_cream",
    "meal", "rice", "hamburger", "dumpling", "noodles"
]
do {
    let frames = try JSONDecoder().decode([String].self, from: FileHandle.standardInput.readDataToEndOfFile())
    guard (1...4).contains(frames.count) else { exit(2) }
    var hits = 0
    var supported = 0
    for frame in frames {
        guard let data = Data(base64Encoded: frame) else { exit(2) }
        let request = VNClassifyImageRequest()
        try VNImageRequestHandler(data: data).perform([request])
        let results = request.results ?? []
        let food = results.filter { foodLabels.contains($0.identifier) }.map(\.confidence).max() ?? 0
        let dish = results.contains { ["plate", "bowl", "pot_cooking"].contains($0.identifier) && $0.confidence >= 0.25 }
        if food >= 0.55 || (food >= 0.30 && dish) { supported += 1 }
        if food >= 0.55 {
            hits += 1
        }
    }
    print(hits, supported)
} catch {
    exit(1)
}
